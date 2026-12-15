//! Meta Conversions API. Purchases are reported from here rather than from the
//! browser: ad blockers can't drop them, and the private order link never
//! reaches Meta.

use axum::http::HeaderMap;
use axum_extra::extract::CookieJar;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::App;

/// What to remember about the visitor until the order is confirmed.
pub fn context(app: &App, headers: &HeaderMap, jar: &CookieJar) -> Option<Value> {
    app.cfg.meta.as_ref()?;
    let header = |name: &str| headers.get(name).and_then(|v| v.to_str().ok()).map(str::trim);
    let cookie = |name: &str| jar.get(name).map(|c| c.value().chars().take(200).collect::<String>());
    Some(json!({
        "client_user_agent": header("user-agent").unwrap_or_default().chars().take(500).collect::<String>(),
        "client_ip_address": header("x-forwarded-for").and_then(|v| v.split(',').next()).map(str::trim),
        "fbp": cookie("_fbp"),
        "fbc": cookie("_fbc"),
    }))
}

fn hash(s: &str) -> String {
    Sha256::digest(s.trim().to_lowercase()).iter().map(|b| format!("{b:02x}")).collect()
}

#[derive(sqlx::FromRow)]
struct Sale {
    id: Uuid,
    number: String,
    phone: String,
    email: String,
    total: i32,
    time: i64,
    ad_context: Value,
    products: Vec<Uuid>,
}

/// Sends confirmed orders. A failure is tried again next minute, for a day.
pub async fn report_sales(app: &App) -> anyhow::Result<()> {
    // Unpaid leftovers aren't sales, and Meta has no use for old ones.
    sqlx::query(
        "UPDATE orders SET ad_context = NULL WHERE ad_context IS NOT NULL
           AND (status = 'cancelled' OR created_at < now() - interval '1 day')",
    )
    .execute(&app.db)
    .await?;
    let Some(cfg) = &app.cfg.meta else { return Ok(()) };
    let sales: Vec<Sale> = sqlx::query_as(
        "SELECT o.id, o.number, o.phone, o.email, o.total, extract(epoch FROM o.created_at)::bigint AS time,
                o.ad_context, ARRAY(SELECT DISTINCT v.product_id FROM order_items i
                    JOIN variants v ON v.id = i.variant_id WHERE i.order_id = o.id) AS products
         FROM orders o WHERE o.ad_context IS NOT NULL AND o.status <> 'pending_payment'
         ORDER BY o.created_at LIMIT 50",
    )
    .fetch_all(&app.db)
    .await?;
    for s in sales {
        let mut user = s.ad_context;
        if let Some(u) = user.as_object_mut() {
            u.retain(|_, v| !v.is_null());
            u.insert("ph".into(), json!([hash(&format!("88{}", s.phone))]));
            if !s.email.is_empty() {
                u.insert("em".into(), json!([hash(&s.email)]));
            }
        }
        let mut body = json!({
            "access_token": cfg.access_token,
            "data": [{
                "event_name": "Purchase",
                "event_time": s.time,
                "event_id": s.number,
                "action_source": "website",
                "event_source_url": format!("{}/checkout", app.cfg.public_url),
                "user_data": user,
                "custom_data": {
                    "currency": "BDT",
                    "value": s.total,
                    "order_id": s.number,
                    "content_type": "product",
                    "content_ids": s.products,
                },
            }],
        });
        if let Some(code) = &cfg.test_code {
            body["test_event_code"] = json!(code);
        }
        let res = app
            .http
            .post(format!("{}/{}/events", cfg.api_url, cfg.pixel_id))
            .json(&body)
            .send()
            .await?;
        let status = res.status();
        if !status.is_success() {
            let reason: Value = res.json().await.unwrap_or_default();
            anyhow::bail!("Meta answered {status}: {}", reason["error"]["message"]);
        }
        sqlx::query("UPDATE orders SET ad_context = NULL WHERE id = $1").bind(s.id).execute(&app.db).await?;
    }
    Ok(())
}
