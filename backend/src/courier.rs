//! Steadfast Courier (https://documenter.getpostman.com/view/26211192/2sAYJ1mhpk).

use std::{sync::Arc, time::Duration};

use anyhow::{Context, Result, bail};
use axum::{
    Json,
    extract::{Path, State},
};
use redis::AsyncCommands;
use reqwest::Method;
use serde_json::{Value, json};
use uuid::Uuid;

use crate::{
    App, Ctx, admin,
    error::{self, AppError},
    notify,
};

/// Ten wrong-key answers lock the account for an hour, even for the right key.
const PAUSE_KEY: &str = "steadfast:paused";

enum Reply {
    Ok(Value),
    /// Steadfast understood and said no.
    Refused(String),
}

/// An `Err` means we don't know whether Steadfast acted on the request.
async fn call(app: &App, method: Method, path: &str, body: Option<Value>) -> Result<Reply> {
    let cfg = app.cfg.steadfast.as_ref().context("Steadfast is not set up")?;
    let mut redis = app.redis.clone();
    if redis.exists(PAUSE_KEY).await? {
        return Ok(Reply::Refused(
            "Steadfast rejected our API keys. Correct them in backend/.env and restart the API.".into(),
        ));
    }
    let mut req = app
        .http
        .request(method, format!("{}{path}", cfg.base_url))
        .header("api-key", &cfg.api_key)
        .header("secret-key", &cfg.secret_key)
        .header("accept", "application/json");
    if let Some(body) = body {
        req = req.json(&body);
    }
    let res = req.send().await?;
    let status = res.status();
    if status == 401 {
        let _: () = redis.set_ex(PAUSE_KEY, 1, 3600).await?;
        tracing::error!("Steadfast rejected the API keys; calls are paused for an hour");
        return Ok(Reply::Refused("Steadfast rejected our API keys. Check them in backend/.env.".into()));
    }
    if status.is_server_error() {
        bail!("Steadfast answered {status}");
    }
    let body: Value = res.json().await.context("Steadfast sent an unreadable answer")?;
    if status.is_success() && body["status"] == 200 {
        return Ok(Reply::Ok(body));
    }
    // Field errors look like {"errors": {"recipient_phone": ["..."]}}.
    let fields: Vec<&str> = body["errors"]
        .as_object()
        .into_iter()
        .flat_map(|o| o.values())
        .flat_map(|v| v.as_array().into_iter().flatten().chain(v.is_string().then_some(v)))
        .filter_map(Value::as_str)
        .collect();
    let reason = if fields.is_empty() {
        body["message"].as_str().unwrap_or("no reason given").to_string()
    } else {
        fields.join(" ")
    };
    Ok(Reply::Refused(format!("Steadfast refused this: {reason}")))
}

/// Clears the key lockout when the API restarts, since the keys may be new.
pub async fn unpause(app: &App) -> Result<()> {
    let _: () = app.redis.clone().del(PAUSE_KEY).await?;
    Ok(())
}

async fn status_by_invoice(app: &App, number: &str) -> Result<Option<String>> {
    Ok(match call(app, Method::GET, &format!("/status_by_invoice/{number}"), None).await? {
        Reply::Ok(v) => v["delivery_status"].as_str().map(String::from),
        Reply::Refused(_) => None,
    })
}

#[derive(sqlx::FromRow)]
struct Parcel {
    id: Uuid,
    name: String,
    phone: String,
    email: String,
    address: String,
    area: String,
    district: String,
    note: String,
    cod: i32,
    retry: bool,
}

/// Books a packed order and marks it shipped.
pub async fn book(State(app): Ctx, Path(number): Path<String>) -> error::Result<Json<Value>> {
    if app.cfg.steadfast.is_none() {
        return error::bad("Add your Steadfast keys to backend/.env first.");
    }
    // The claim stops two clicks, or two people, from booking at the same time.
    let p: Parcel = sqlx::query_as(
        "WITH o AS (SELECT * FROM orders WHERE number = $1 AND status = 'packed' AND courier_status IS NULL
                      AND (courier_booking_at IS NULL OR courier_booking_at < now() - interval '1 minute')
                    FOR UPDATE)
         UPDATE orders SET courier_booking_at = now() FROM o WHERE orders.id = o.id
         RETURNING o.id, o.name, o.phone, o.email, o.address, o.area, o.district, o.note,
             CASE WHEN o.payment_status = 'unpaid' THEN o.total ELSE 0 END AS cod,
             o.courier_booking_at IS NOT NULL AS retry",
    )
    .bind(&number)
    .fetch_optional(&app.db)
    .await?
    .ok_or_else(|| {
        AppError::Conflict("This order isn't ready to book, or a booking started less than a minute ago.".into())
    })?;

    let mut body = json!({
        "invoice": number,
        "recipient_name": p.name,
        "recipient_phone": p.phone,
        "recipient_address": format!("{}, {}, {}", p.address, p.area, p.district),
        "cod_amount": p.cod,
        "note": p.note,
    });
    if !p.email.is_empty() {
        body["recipient_email"] = json!(p.email);
    }
    let reply = call(&app, Method::POST, "/create_order", Some(body)).await;
    let (id, tracking, status) = match reply {
        Ok(Reply::Ok(v)) => {
            let c = &v["consignment"];
            let id = match &c["consignment_id"] {
                Value::String(s) => Some(s.clone()),
                Value::Number(n) => Some(n.to_string()),
                _ => None,
            };
            (
                id,
                c["tracking_code"].as_str().map(String::from),
                c["status"].as_str().unwrap_or("in_review").to_string(),
            )
        }
        // Steadfast refuses a repeated invoice, so after a lost answer a refusal
        // can mean the first try worked. On a first try it can't.
        Ok(Reply::Refused(reason)) => {
            let found = if p.retry { status_by_invoice(&app, &number).await.ok().flatten() } else { None };
            match found {
                Some(status) => (None, None, status),
                None => {
                    sqlx::query("UPDATE orders SET courier_booking_at = NULL WHERE id = $1")
                        .bind(p.id)
                        .execute(&app.db)
                        .await?;
                    return Err(AppError::Conflict(reason));
                }
            }
        }
        Err(e) => {
            tracing::warn!("{number}: booking with Steadfast: {e:#}");
            match status_by_invoice(&app, &number).await {
                Ok(Some(status)) => (None, None, status),
                _ => {
                    return Err(AppError::Conflict(
                        "Steadfast didn't answer. Wait a minute and press the button again. It won't book the parcel twice."
                            .into(),
                    ));
                }
            }
        }
    };

    let mut tx = app.db.begin().await?;
    let moved = sqlx::query(
        "UPDATE orders SET courier_id = $2, tracking_code = $3, courier_status = $4,
             status = CASE WHEN status = 'packed' THEN 'shipped' ELSE status END
         WHERE id = $1 RETURNING status",
    )
    .bind(p.id)
    .bind(id)
    .bind(tracking)
    .bind(status)
    .fetch_one(&mut *tx)
    .await?;
    if sqlx::Row::get::<String, _>(&moved, 0) == "shipped" {
        notify::order(&app, &mut tx, p.id, notify::Event::Shipped).await?;
    } else {
        tracing::error!("{number} was cancelled while it was being booked. Cancel the parcel with Steadfast.");
    }
    tx.commit().await?;
    admin::get_order(State(app), Path(number)).await
}

/// Follows parcels until Steadfast settles them.
pub async fn sync(app: &Arc<App>) -> Result<()> {
    if app.cfg.steadfast.is_none() {
        return Ok(());
    }
    let parcels: Vec<(Uuid, String, Option<String>)> = sqlx::query_as(
        "SELECT id, number, courier_id FROM orders
         WHERE status = 'shipped' AND courier_status IS NOT NULL
           AND courier_status NOT IN ('delivered', 'partial_delivered', 'cancelled')
         ORDER BY courier_checked_at NULLS FIRST LIMIT 500",
    )
    .fetch_all(&app.db)
    .await?;
    for (id, number, courier_id) in parcels {
        let path = match courier_id {
            Some(c) => format!("/status_by_cid/{c}"),
            None => format!("/status_by_invoice/{number}"),
        };
        let status = match call(app, Method::GET, &path, None).await? {
            Reply::Ok(v) => v["delivery_status"].as_str().map(String::from),
            Reply::Refused(reason) => {
                tracing::warn!("{number}: {reason}");
                if app.redis.clone().exists(PAUSE_KEY).await? {
                    return Ok(());
                }
                None
            }
        };
        // Only the final "delivered" counts. "..._approval_pending" is the
        // rider's word, and Steadfast can still change it.
        let mut tx = app.db.begin().await?;
        let now: Option<String> = sqlx::query_scalar(
            "UPDATE orders SET courier_checked_at = now(), courier_status = coalesce($2, courier_status),
                 status = CASE WHEN $2 = 'delivered' THEN 'delivered' ELSE status END,
                 payment_status = CASE WHEN $2 = 'delivered' AND payment_method = 'cod' AND payment_status = 'unpaid'
                                       THEN 'paid' ELSE payment_status END
             WHERE id = $1 AND status = 'shipped' RETURNING status",
        )
        .bind(id)
        .bind(status)
        .fetch_optional(&mut *tx)
        .await?;
        if now.as_deref() == Some("delivered") {
            notify::order(app, &mut tx, id, notify::Event::Delivered).await?;
        }
        tx.commit().await?;
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    Ok(())
}
