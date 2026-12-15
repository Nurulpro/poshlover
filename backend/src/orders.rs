use std::sync::Arc;

use axum::{
    Json,
    extract::{Path, Query, State},
    http::HeaderMap,
};
use axum_extra::extract::CookieJar;
use redis::AsyncCommands;
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::PgConnection;
use uuid::Uuid;

use crate::{
    App, Ctx,
    auth::{MaybeUser, User, normalize_phone, random_token, valid_email},
    cart, coupons,
    error::{AppError, Result, bad, constraint_name},
    meta, notify, payments, search,
};

/// How long stock is held while a customer pays online.
const HOLD: &str = "30 minutes";

pub const DISTRICTS: [&str; 64] = [
    "Bagerhat", "Bandarban", "Barguna", "Barishal", "Bhola", "Bogura", "Brahmanbaria", "Chandpur",
    "Chapai Nawabganj", "Chattogram", "Chuadanga", "Cox's Bazar", "Cumilla", "Dhaka", "Dinajpur",
    "Faridpur", "Feni", "Gaibandha", "Gazipur", "Gopalganj", "Habiganj", "Jamalpur", "Jashore",
    "Jhalokati", "Jhenaidah", "Joypurhat", "Khagrachhari", "Khulna", "Kishoreganj", "Kurigram",
    "Kushtia", "Lakshmipur", "Lalmonirhat", "Madaripur", "Magura", "Manikganj", "Meherpur",
    "Moulvibazar", "Munshiganj", "Mymensingh", "Naogaon", "Narail", "Narayanganj", "Narsingdi",
    "Natore", "Netrokona", "Nilphamari", "Noakhali", "Pabna", "Panchagarh", "Patuakhali",
    "Pirojpur", "Rajbari", "Rajshahi", "Rangamati", "Rangpur", "Satkhira", "Shariatpur",
    "Sherpur", "Sirajganj", "Sunamganj", "Sylhet", "Tangail", "Thakurgaon",
];

#[derive(Deserialize)]
pub struct Checkout {
    name: String,
    phone: String,
    #[serde(default)]
    email: String,
    address: String,
    area: String,
    district: String,
    #[serde(default)]
    note: String,
    payment_method: String,
    /// Generated once per checkout page, so a double tap can't order twice.
    idempotency_key: String,
    /// What the customer saw; if prices moved since, we stop and tell them.
    expected_total: i32,
    #[serde(default)]
    coupon: String,
    /// The code texted to cash-on-delivery buyers.
    #[serde(default)]
    otp: String,
    #[serde(default)]
    resend_otp: bool,
}

#[derive(sqlx::FromRow)]
pub struct Order {
    pub id: Uuid,
    pub number: String,
    pub access_token: String,
    pub status: String,
    pub payment_method: String,
    pub name: String,
    pub phone: String,
    pub email: String,
    pub address: String,
    pub area: String,
    pub district: String,
    pub total: i32,
}

pub async fn checkout(
    State(app): Ctx,
    MaybeUser(user): MaybeUser,
    jar: CookieJar,
    headers: HeaderMap,
    Json(b): Json<Checkout>,
) -> Result<Json<Value>> {
    if !(16..=100).contains(&b.idempotency_key.len()) {
        return bad("Reload the page and try again.");
    }
    if let Some(order) = find_by(&app, "idempotency_key", &b.idempotency_key).await? {
        return respond(&app, order).await;
    }

    let (name, email, address, area) =
        (b.name.trim(), b.email.trim(), b.address.trim(), b.area.trim());
    if name.is_empty() || name.len() > 200 {
        return bad("Enter the name of the person receiving the order.");
    }
    let Some(phone) = normalize_phone(&b.phone) else {
        return bad("Enter a valid mobile number, like 01712345678.");
    };
    if !email.is_empty() && !valid_email(email) {
        return bad("Enter a valid email address.");
    }
    if address.len() < 5 || address.chars().count() > 300 {
        return bad("Enter the full delivery address.");
    }
    if area.is_empty() || area.len() > 100 {
        return bad("Enter the area or thana.");
    }
    if !DISTRICTS.contains(&b.district.as_str()) {
        return bad("Choose a district.");
    }
    if b.note.len() > 1000 {
        return bad("Shorten the delivery note.");
    }
    let online = match b.payment_method.as_str() {
        "cod" => false,
        "bkash" if app.cfg.bkash.is_some() => true,
        "sslcommerz" if app.cfg.sslcommerz.is_some() => {
            if email.is_empty() {
                return bad("Enter an email address. The payment gateway sends your receipt there.");
            }
            true
        }
        _ => return bad("Choose a payment method."),
    };

    let cart_key = cart::key(&user, &jar);
    let mut lines = cart::lines(&app, cart_key.as_deref()).await?;
    if lines.is_empty() {
        return bad("Your bag is empty.");
    }
    let subtotal = cart::subtotal(&lines);
    let user_id = user.as_ref().map(|u| u.id);
    let coupon = match b.coupon.trim() {
        "" => None,
        code => {
            let mut db = app.db.acquire().await?;
            Some(coupons::evaluate(&mut db, code, subtotal, &phone, user_id, false).await?)
        }
    };
    let discount = coupon.as_ref().map_or(0, |c| c.discount);
    let shipping = if coupon.as_ref().is_some_and(|c| c.free_delivery) {
        0
    } else {
        app.cfg.shipping_fee(&b.district, subtotal)
    };
    let total = subtotal - discount + shipping;
    if total != b.expected_total {
        return Err(AppError::Conflict(
            "A price in your bag changed. Check the new total and place the order again.".into(),
        ));
    }

    if online && total < 10 {
        return bad("This total is too small to pay online. Choose cash on delivery.");
    }

    let mut phone_verified = false;
    if !online
        && app.cfg.cod_otp
        && app.cfg.sms.is_some()
        && let Some(buyer) = &cart_key
    {
        if !confirm_phone(&app, &phone, buyer, b.otp.trim(), b.resend_otp).await? {
            return Ok(Json(json!({ "otp_required": true })));
        }
        phone_verified = true;
    }

    // Always lock rows in the same order so two checkouts can't deadlock.
    lines.sort_by_key(|l| l.variant_id);
    let mut tx = app.db.begin().await?;
    // If the same submit arrived twice at once, the second waits here and gets the first one's order.
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))")
        .bind(&b.idempotency_key)
        .execute(&mut *tx)
        .await?;
    let first: Option<Order> = sqlx::query_as("SELECT * FROM orders WHERE idempotency_key = $1")
        .bind(&b.idempotency_key)
        .fetch_optional(&mut *tx)
        .await?;
    if let Some(order) = first {
        drop(tx);
        return respond(&app, order).await;
    }
    for l in &lines {
        let taken = sqlx::query(
            "UPDATE variants SET stock = stock - $2
             WHERE id = $1 AND stock >= $2 AND price = $3
               AND (expires_on IS NULL OR expires_on > current_date)",
        )
        .bind(l.variant_id)
        .bind(l.qty)
        .bind(l.price)
        .execute(&mut *tx)
        .await?
        .rows_affected();
        if taken == 0 {
            let option = [l.color.as_str(), l.size.as_str()]
                .into_iter()
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join(", ");
            return Err(AppError::Conflict(format!(
                "{} ({option}) is no longer available in that quantity. Update your bag to continue.",
                l.name
            )));
        }
    }

    // Judged again under a lock: someone may have taken the last use meanwhile.
    if let Some(c) = &coupon
        && coupons::evaluate(&mut tx, &c.code, subtotal, &phone, user_id, true).await? != *c
    {
        return Err(AppError::Conflict("This code just changed. Apply it again.".into()));
    }

    let inserted: std::result::Result<Order, sqlx::Error> = sqlx::query_as(&format!(
        "INSERT INTO orders (access_token, idempotency_key, user_id, status, payment_method, name,
             phone, email, address, area, district, note, subtotal, shipping, total, phone_verified,
             discount, coupon_id, coupon_code, ad_context, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20,
             CASE WHEN $4 = 'pending_payment' THEN now() + interval '{HOLD}' END)
         RETURNING *"
    ))
    // Half length keeps the link short enough for one text message.
    .bind(&random_token()[..32])
    .bind(&b.idempotency_key)
    .bind(user_id)
    .bind(if online { "pending_payment" } else { "placed" })
    .bind(&b.payment_method)
    .bind(name)
    .bind(&phone)
    .bind(email)
    .bind(address)
    .bind(area)
    .bind(&b.district)
    .bind(b.note.trim())
    .bind(subtotal)
    .bind(shipping)
    .bind(total)
    .bind(phone_verified)
    .bind(discount)
    .bind(coupon.as_ref().map(|c| c.id))
    .bind(coupon.as_ref().map(|c| &c.code))
    .bind(meta::context(&app, &headers, &jar))
    .fetch_one(&mut *tx)
    .await;
    let order = match inserted {
        Ok(o) => o,
        Err(e) if constraint_name(&e) == Some("orders_idempotency_key_key") => {
            // The same submit arrived twice at once; the other one won.
            tx.rollback().await?;
            let order = find_by(&app, "idempotency_key", &b.idempotency_key).await?;
            return respond(&app, order.ok_or(AppError::NotFound)?).await;
        }
        Err(e) => return Err(e.into()),
    };
    for l in &lines {
        sqlx::query(
            "INSERT INTO order_items (order_id, variant_id, name, slug, sku, size, color, image_key, price, qty)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
        )
        .bind(order.id)
        .bind(l.variant_id)
        .bind(&l.name)
        .bind(&l.slug)
        .bind(&l.sku)
        .bind(&l.size)
        .bind(&l.color)
        .bind(&l.image_key)
        .bind(l.price)
        .bind(l.qty)
        .execute(&mut *tx)
        .await?;
    }
    if !online {
        notify::order(&app, &mut tx, order.id, notify::Event::Placed).await?;
    }
    tx.commit().await?;

    // The order exists now, so nothing below may fail the request.
    if let Some(k) = cart_key
        && let Err(e) = app.redis.clone().del::<_, ()>(k).await
    {
        tracing::warn!("clearing cart: {e}");
    }
    stock_changed(&app, lines.iter().map(|l| l.product_id).collect());
    respond(&app, order).await
}

/// Checks that a cash-on-delivery buyer holds the phone they typed. Returns
/// false when a code was sent and we're waiting for it.
async fn confirm_phone(app: &App, phone: &str, buyer: &str, code: &str, resend: bool) -> Result<bool> {
    let mut redis = app.redis.clone();
    let done = format!("phone_ok:{phone}:{buyer}");
    if redis.exists(&done).await? {
        return Ok(true);
    }
    let key = format!("otp:{phone}:{buyer}");
    let tries_key = format!("otp_tries:{phone}:{buyer}");
    let stored: Option<String> = redis.get(&key).await?;

    if !code.is_empty() && !resend {
        let Some(stored) = stored else {
            return bad("That code has expired. Ask for a new one.");
        };
        let tries: i64 = redis.incr(&tries_key, 1).await?;
        let _: () = redis.expire(&tries_key, 600).await?;
        if tries > 5 {
            let _: () = redis.del(&key).await?;
            return bad("Too many wrong codes. Ask for a new one.");
        }
        if stored != code {
            return bad("That code isn't right. Check the text message and try again.");
        }
        let _: () = redis.del(&[&key, &tries_key]).await?;
        let _: () = redis.set_ex(&done, 1, 86400).await?;
        return Ok(true);
    }
    if stored.is_some() && !resend {
        return Ok(false);
    }

    let count = async |key: String, seconds: i64| -> Result<i64> {
        let mut redis = app.redis.clone();
        let n: i64 = redis.incr(&key, 1).await?;
        if n == 1 {
            let _: () = redis.expire(&key, seconds).await?;
        }
        Ok(n)
    };
    if count(format!("otp_sent:{phone}"), 900).await? > 3 {
        return Err(AppError::Conflict(
            "We've sent several codes to this number. Wait 15 minutes, or pay online instead.".into(),
        ));
    }
    if count("otp_hour".into(), 3600).await? > app.cfg.otp_hourly_max {
        tracing::error!("OTP_HOURLY_MAX reached; cash-on-delivery checkout is paused");
        return Err(AppError::Conflict(
            "We can't send codes right now. Try again later, or pay online instead.".into(),
        ));
    }
    let code = format!("{:06}", rand::random_range(0..1_000_000));
    let _: () = redis.set_ex(&key, &code, 600).await?;
    let _: () = redis.del(&tries_key).await?;
    let text = format!("{code} is your Poshlover code to confirm your order. Don't share it with anyone.");
    if let Err(e) = notify::send_sms(app, phone, &text).await {
        tracing::error!("sending a checkout code: {e:#}");
        let _: () = redis.del(&key).await?;
        return Err(AppError::Conflict("We couldn't text that number. Check it and try again.".into()));
    }
    Ok(false)
}

/// `column` is always a literal from our own code, never user input.
async fn find_by(app: &App, column: &'static str, value: &str) -> Result<Option<Order>> {
    Ok(sqlx::query_as(&format!("SELECT * FROM orders WHERE {column} = $1"))
        .bind(value)
        .fetch_optional(&app.db)
        .await?)
}

/// Sends the customer on to pay, or to the order page. If the gateway is down
/// the order is kept and the order page offers to try again.
async fn respond(app: &Arc<App>, order: Order) -> Result<Json<Value>> {
    let mut pay_url = None;
    if order.status == "pending_payment" {
        match payments::start(app, &order).await {
            Ok(url) => pay_url = Some(url),
            Err(e) => tracing::error!("starting payment for {}: {e:#}", order.number),
        }
    }
    Ok(Json(json!({
        "number": order.number, "token": order.access_token, "pay_url": pay_url,
    })))
}

pub fn stock_changed(app: &Arc<App>, product_ids: Vec<Uuid>) {
    let app = app.clone();
    tokio::spawn(async move {
        if let Err(e) = search::index(&app, &product_ids).await {
            tracing::warn!("updating search: {e:#}");
        }
        let slugs: std::result::Result<Vec<String>, _> =
            sqlx::query_scalar("SELECT 'product:' || slug FROM products WHERE id = ANY($1)")
                .bind(&product_ids)
                .fetch_all(&app.db)
                .await;
        if let Ok(tags) = slugs {
            app.revalidate(tags);
        }
    });
}

#[derive(Deserialize)]
pub struct Access {
    #[serde(default)]
    pub token: String,
}

/// Only the holder of the order link, or the signed-in buyer, may see an order.
pub async fn authorized(app: &App, number: &str, token: &str, user: &Option<User>) -> Result<Order> {
    sqlx::query_as("SELECT * FROM orders WHERE number = $1 AND (access_token = $2 OR user_id = $3)")
        .bind(number)
        .bind(token)
        .bind(user.as_ref().map(|u| u.id))
        .fetch_optional(&app.db)
        .await?
        .ok_or(AppError::NotFound)
}

pub async fn details(app: &App, id: Uuid) -> Result<Value> {
    Ok(sqlx::query_scalar(
        "SELECT to_jsonb(o) - 'access_token' - 'idempotency_key' - 'user_id' - 'ad_context' - 'coupon_id' || jsonb_build_object(
            'reviewed', (SELECT coalesce(jsonb_agg(r.product_id), '[]') FROM reviews r WHERE r.order_id = o.id),
            'items', (SELECT jsonb_agg(to_jsonb(i) - 'order_id' - 'image_key' || jsonb_build_object(
                'product_id', (SELECT v.product_id FROM variants v WHERE v.id = i.variant_id),
                'image', CASE WHEN i.image_key = '' THEN '' ELSE $2::text || i.image_key END)
                ORDER BY i.name, i.sku) FROM order_items i WHERE i.order_id = o.id))
         FROM orders o WHERE o.id = $1",
    )
    .bind(id)
    .bind(&app.media.base_url)
    .fetch_one(&app.db)
    .await?)
}

pub async fn show(
    State(app): Ctx,
    MaybeUser(user): MaybeUser,
    Path(number): Path<String>,
    Query(a): Query<Access>,
) -> Result<Json<Value>> {
    let order = authorized(&app, &number, &a.token, &user).await?;
    Ok(Json(details(&app, order.id).await?))
}

pub async fn mine(State(app): Ctx, user: User) -> Result<Json<Vec<Value>>> {
    Ok(Json(
        sqlx::query_scalar(
            "SELECT jsonb_build_object('number', o.number, 'status', o.status, 'total', o.total,
                'payment_status', o.payment_status, 'created_at', o.created_at,
                'count', (SELECT sum(qty) FROM order_items i WHERE i.order_id = o.id))
             FROM orders o WHERE o.user_id = $1 ORDER BY o.created_at DESC LIMIT 100",
        )
        .bind(user.id)
        .fetch_all(&app.db)
        .await?,
    ))
}

/// Starts another payment attempt for an order still waiting to be paid.
pub async fn pay(
    State(app): Ctx,
    MaybeUser(user): MaybeUser,
    Path(number): Path<String>,
    Query(a): Query<Access>,
) -> Result<Json<Value>> {
    let order = authorized(&app, &number, &a.token, &user).await?;
    if order.status != "pending_payment" {
        return Err(AppError::Conflict("This order is no longer waiting for payment.".into()));
    }
    let url = payments::start(&app, &order).await.map_err(|e| {
        tracing::error!("starting payment for {}: {e:#}", order.number);
        AppError::Conflict("The payment service isn't responding. Try again in a minute.".into())
    })?;
    Ok(Json(json!({ "pay_url": url })))
}

/// Cancels an order and puts its stock back. Returns the affected products, or
/// None when the order can no longer be cancelled.
pub async fn cancel(
    tx: &mut PgConnection,
    id: Uuid,
    only_if_expired: bool,
) -> anyhow::Result<Option<Vec<Uuid>>> {
    let changed = sqlx::query(
        "UPDATE orders SET status = 'cancelled', expires_at = NULL,
             payment_status = CASE WHEN payment_status = 'paid' THEN 'refund_due' ELSE payment_status END
         WHERE id = $1 AND status NOT IN ('cancelled', 'delivered')
           AND (NOT $2 OR (status = 'pending_payment' AND expires_at < now()))",
    )
    .bind(id)
    .bind(only_if_expired)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    if changed == 0 {
        return Ok(None);
    }
    Ok(Some(
        sqlx::query_scalar(
            "WITH back AS (
                 SELECT variant_id, qty FROM order_items
                 WHERE order_id = $1 AND variant_id IS NOT NULL ORDER BY variant_id)
             UPDATE variants v SET stock = v.stock + back.qty
             FROM back WHERE v.id = back.variant_id RETURNING v.product_id",
        )
        .bind(id)
        .fetch_all(&mut *tx)
        .await?,
    ))
}

pub async fn release_expired(app: &Arc<App>) -> anyhow::Result<()> {
    let ids: Vec<Uuid> = sqlx::query_scalar(
        "SELECT id FROM orders WHERE status = 'pending_payment' AND expires_at < now() LIMIT 100",
    )
    .fetch_all(&app.db)
    .await?;
    for id in ids {
        // The customer may have paid and closed the tab before coming back.
        match payments::recover(app, id).await {
            Ok(true) => continue,
            Ok(false) => {}
            Err(e) => {
                tracing::warn!("checking payment before release: {e:#}");
                continue; // try again next minute rather than cancel a paid order
            }
        }
        let mut tx = app.db.begin().await?;
        if let Some(products) = cancel(&mut tx, id, true).await? {
            tx.commit().await?;
            stock_changed(app, products);
        }
    }
    Ok(())
}
