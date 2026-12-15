mod admin;
mod alerts;
mod auth;
mod cart;
mod catalog;
mod config;
mod coupons;
mod courier;
mod error;
mod media;
mod meta;
mod notify;
mod orders;
mod payments;
mod reports;
mod reviews;
mod search;
mod seed;
mod wishlist;

use std::{sync::Arc, time::Duration};

use anyhow::{Context, Result};
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, State},
    routing::{get, post, put},
};
use redis::aio::ConnectionManager;
use serde_json::{Value, json};
use sqlx::postgres::{PgPool, PgPoolOptions};
use tracing_subscriber::{Layer, layer::SubscriberExt, util::SubscriberInitExt};
use tower_http::{compression::CompressionLayer, trace::TraceLayer};

pub struct App {
    pub db: PgPool,
    pub redis: ConnectionManager,
    pub http: reqwest::Client,
    pub media: media::Media,
    pub mailer: Option<notify::Mailer>,
    pub cfg: config::Config,
}

pub type Ctx = State<Arc<App>>;

impl App {
    /// Tells Next.js to rebuild cached pages. Pages also refresh on their own,
    /// so a failure here only delays the change.
    pub fn revalidate(self: &Arc<Self>, tags: Vec<String>) {
        let app = self.clone();
        tokio::spawn(async move {
            let res = app
                .http
                .post(format!("{}/internal/revalidate", app.cfg.web_internal_url))
                .bearer_auth(&app.cfg.revalidate_secret)
                .json(&json!({ "tags": tags }))
                .send()
                .await
                .and_then(|r| r.error_for_status());
            if let Err(e) = res {
                tracing::warn!("page refresh failed: {e}");
            }
        });
    }
}

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    let (alert_tx, alert_rx) = tokio::sync::mpsc::channel(200);
    let filter = tracing_subscriber::EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| "info,poshlover_api=debug".into());
    tracing_subscriber::registry()
        .with(tracing_subscriber::fmt::layer().with_filter(filter))
        .with(alerts::AlertLayer(alert_tx))
        .init();

    let cfg = config::Config::from_env()?;
    let db = PgPoolOptions::new()
        .max_connections(20)
        .acquire_timeout(Duration::from_secs(5))
        .connect(&cfg.database_url)
        .await
        .context("connecting to PostgreSQL")?;
    sqlx::migrate!().run(&db).await?;
    let app = Arc::new(App {
        db,
        redis: ConnectionManager::new(redis::Client::open(cfg.redis_url.as_str())?)
            .await
            .context("connecting to Redis/Valkey")?,
        http: reqwest::Client::builder().timeout(Duration::from_secs(30)).build()?,
        media: media::Media::new(&cfg)?,
        mailer: notify::Mailer::new(&cfg)?,
        cfg,
    });

    match std::env::args().nth(1).as_deref() {
        None | Some("serve") => serve(app, alert_rx).await,
        Some("seed") => seed::run(&app).await,
        Some("create-admin") => auth::create_admin(&app).await,
        Some("reindex") => {
            search::setup(&app).await?;
            println!("Indexed {} products", search::reindex_all(&app).await?);
            Ok(())
        }
        Some(other) => {
            anyhow::bail!("unknown command {other}; use serve, seed, create-admin or reindex")
        }
    }
}

async fn serve(app: Arc<App>, errors: tokio::sync::mpsc::Receiver<String>) -> Result<()> {
    courier::unpause(&app).await?;
    tokio::spawn(maintenance(app.clone()));
    tokio::spawn(notify::worker(app.clone()));
    tokio::spawn(alerts::worker(app.clone(), errors));

    let admin = Router::new()
        .route("/stats", get(admin::stats))
        .route("/orders", get(admin::list_orders))
        .route("/orders/{number}", get(admin::get_order))
        .route("/orders/{number}/status", post(admin::set_status))
        .route("/orders/{number}/refunded", post(admin::mark_refunded))
        .route("/orders/{number}/book", post(courier::book))
        .route("/products", get(admin::list_products).post(admin::create_product))
        .route("/products/{id}", get(admin::get_product).put(admin::update_product))
        .route("/categories", post(admin::create_category))
        .route("/coupons", get(coupons::list).post(coupons::create))
        .route("/coupons/{id}", put(coupons::update))
        .route("/reviews", get(reviews::admin_list))
        .route("/reviews/{id}", post(reviews::decide))
        .route("/reports", get(reports::summary))
        .route("/reports/orders.csv", get(reports::export))
        .route(
            "/media",
            post(admin::upload).layer(DefaultBodyLimit::max(9 * 1024 * 1024)),
        )
        .route_layer(axum::middleware::from_fn_with_state(app.clone(), auth::require_admin));

    let api = Router::new()
        .route("/health", get(health))
        .route("/config", get(store_config))
        .route("/categories", get(catalog::categories))
        .route("/products", get(search::list))
        .route("/products/{slug}", get(catalog::product))
        .route("/products/{slug}/reviews", get(reviews::public))
        .route("/sitemap", get(catalog::sitemap))
        .route("/auth/register", post(auth::register))
        .route("/auth/login", post(auth::login))
        .route("/auth/logout", post(auth::logout))
        .route("/auth/forgot", post(auth::forgot))
        .route("/auth/reset", post(auth::reset))
        .route("/auth/me", get(auth::me))
        .route("/cart", get(cart::show))
        .route("/cart/items", post(cart::add).put(cart::set))
        .route("/wishlist", get(wishlist::list))
        .route("/wishlist/ids", get(wishlist::list_ids))
        .route("/wishlist/{id}", put(wishlist::add).delete(wishlist::remove))
        .route("/coupon", post(coupons::check))
        .route("/checkout", post(orders::checkout))
        .route("/orders", get(orders::mine))
        .route("/orders/{number}", get(orders::show))
        .route("/orders/{number}/pay", post(orders::pay))
        .route("/orders/{number}/reviews", post(reviews::create))
        .route(
            "/orders/{number}/photos",
            post(reviews::upload).layer(DefaultBodyLimit::max(11 * 1024 * 1024)),
        )
        .route("/payments/sslcommerz/{event}", post(payments::sslcommerz::callback))
        .route("/payments/bkash/callback", get(payments::bkash::callback))
        .nest("/admin", admin);

    let router = Router::new()
        .nest("/api", api)
        .route("/media/{*key}", get(catalog::media))
        .layer(CompressionLayer::new())
        .layer(TraceLayer::new_for_http())
        .with_state(app.clone());

    let listener = tokio::net::TcpListener::bind(&app.cfg.listen_addr).await?;
    tracing::info!("listening on http://{}", app.cfg.listen_addr);
    axum::serve(listener, router)
        .with_graceful_shutdown(async {
            tokio::signal::ctrl_c().await.ok();
        })
        .await?;
    Ok(())
}

/// Releases stock held by unpaid orders every minute, follows parcels every 10
/// minutes and rebuilds the search index every 30 minutes, which repairs any update that was missed.
async fn maintenance(app: Arc<App>) {
    let mut tick = tokio::time::interval(Duration::from_secs(60));
    let mut minute = 0u64;
    loop {
        tick.tick().await;
        if let Err(e) = orders::release_expired(&app).await {
            tracing::error!("releasing expired orders: {e:#}");
        }
        if let Err(e) = meta::report_sales(&app).await {
            tracing::warn!("reporting sales to Meta: {e:#}");
        }
        if minute % 10 == 0
            && let Err(e) = courier::sync(&app).await
        {
            tracing::error!("checking Steadfast parcels: {e:#}");
        }
        if minute % 30 == 0 {
            let res = async {
                search::setup(&app).await?;
                search::reindex_all(&app).await
            };
            if let Err(e) = res.await {
                tracing::error!("reindexing search: {e:#}");
            }
        }
        minute += 1;
    }
}

async fn health(State(app): Ctx) -> error::Result<Json<Value>> {
    sqlx::query("SELECT 1").execute(&app.db).await?;
    redis::cmd("PING").query_async::<()>(&mut app.redis.clone()).await?;
    Ok(Json(json!({ "ok": true })))
}

async fn store_config(State(app): Ctx) -> Json<Value> {
    let mut methods = vec!["cod"];
    if app.cfg.bkash.is_some() {
        methods.push("bkash");
    }
    if app.cfg.sslcommerz.is_some() {
        methods.push("sslcommerz");
    }
    Json(json!({
        "payment_methods": methods,
        "shipping_dhaka": app.cfg.shipping_dhaka,
        "shipping_outside": app.cfg.shipping_outside,
        "free_shipping_over": app.cfg.free_shipping_over,
        "password_reset": app.mailer.is_some(),
        "steadfast": app.cfg.steadfast.is_some(),
        "pixel_id": app.cfg.meta.as_ref().map(|m| &m.pixel_id),
        "shop": {
            "phone": app.cfg.shop_phone,
            "email": app.cfg.shop_email,
            "address": app.cfg.shop_address,
        },
    }))
}
