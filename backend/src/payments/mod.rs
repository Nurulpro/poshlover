pub mod bkash;
pub mod sslcommerz;

use std::sync::Arc;

use anyhow::{Result, bail};
use axum::response::Redirect;
use serde_json::Value;
use uuid::Uuid;

use crate::{App, notify, orders::Order};

#[derive(sqlx::FromRow)]
pub struct Payment {
    pub id: Uuid,
    pub order_id: Uuid,
    pub amount: i32,
    pub status: String,
    pub number: String,
    pub access_token: String,
    pub order_status: String,
}

/// What a gateway says about one payment attempt.
pub enum Outcome {
    Paid { txn_id: String, amount: f64, raw: Value },
    Failed(Value),
}

/// Opens a payment with the order's gateway and returns the page to send the customer to.
pub async fn start(app: &App, order: &Order) -> Result<String> {
    // Give every attempt a fresh window, so stock isn't released mid-payment.
    sqlx::query(
        "UPDATE orders SET expires_at = now() + interval '30 minutes'
         WHERE id = $1 AND status = 'pending_payment'",
    )
    .bind(order.id)
    .execute(&app.db)
    .await?;
    let (reference, url) = match order.payment_method.as_str() {
        "bkash" => bkash::create(app, order).await?,
        "sslcommerz" => {
            // Saved first: the gateway may call back before our request returns.
            let reference = sslcommerz::new_reference();
            record(app, order, &reference).await?;
            return sslcommerz::create(app, order, &reference).await;
        }
        other => bail!("{other} orders are not paid online"),
    };
    record(app, order, &reference).await?;
    Ok(url)
}

async fn record(app: &App, order: &Order, reference: &str) -> Result<()> {
    sqlx::query(
        "INSERT INTO payments (order_id, provider, provider_ref, amount) VALUES ($1, $2, $3, $4)",
    )
    .bind(order.id)
    .bind(&order.payment_method)
    .bind(reference)
    .bind(order.total)
    .execute(&app.db)
    .await?;
    Ok(())
}

pub async fn find(app: &App, provider: &str, reference: &str) -> Result<Option<Payment>> {
    Ok(sqlx::query_as(
        "SELECT p.id, p.order_id, p.amount, p.status, o.number, o.access_token, o.status AS order_status
         FROM payments p JOIN orders o ON o.id = p.order_id
         WHERE p.provider = $1 AND p.provider_ref = $2",
    )
    .bind(provider)
    .bind(reference)
    .fetch_optional(&app.db)
    .await?)
}

/// Records the gateway's answer. Safe to call any number of times, since
/// gateways repeat notifications. Returns whether the payment is paid.
pub async fn settle(app: &App, p: &Payment, outcome: Outcome) -> Result<bool> {
    let mut tx = app.db.begin().await?;
    let status: String = sqlx::query_scalar("SELECT status FROM payments WHERE id = $1 FOR UPDATE")
        .bind(p.id)
        .fetch_one(&mut *tx)
        .await?;
    if status == "paid" {
        return Ok(true);
    }
    let (txn_id, raw) = match outcome {
        Outcome::Paid { txn_id, amount, raw } if (amount - f64::from(p.amount)).abs() < 0.01 => {
            (txn_id, raw)
        }
        Outcome::Paid { amount, raw, .. } => {
            tracing::error!("{}: gateway reported {amount}, expected {}", p.number, p.amount);
            fail(&mut tx, p.id, raw).await?;
            tx.commit().await?;
            return Ok(false);
        }
        Outcome::Failed(raw) => {
            fail(&mut tx, p.id, raw).await?;
            tx.commit().await?;
            return Ok(false);
        }
    };
    sqlx::query("UPDATE payments SET status = 'paid', txn_id = $2, raw = $3 WHERE id = $1")
        .bind(p.id)
        .bind(txn_id)
        .bind(raw)
        .execute(&mut *tx)
        .await?;
    // Money that arrives for a cancelled or already paid order must go back.
    let order_status: String = sqlx::query_scalar(
        "UPDATE orders SET
             payment_status = CASE WHEN status = 'pending_payment' THEN 'paid' ELSE 'refund_due' END,
             status = CASE WHEN status = 'pending_payment' THEN 'placed' ELSE status END,
             expires_at = NULL
         WHERE id = $1 RETURNING payment_status",
    )
    .bind(p.order_id)
    .fetch_one(&mut *tx)
    .await?;
    if order_status == "paid" {
        notify::order(app, &mut tx, p.order_id, notify::Event::Placed).await?;
    }
    tx.commit().await?;
    if order_status == "refund_due" {
        tracing::error!("{}: payment received but the order wasn't awaiting it; refund due", p.number);
    }
    Ok(true)
}

async fn fail(tx: &mut sqlx::PgConnection, id: Uuid, raw: Value) -> Result<()> {
    sqlx::query("UPDATE payments SET status = 'failed', raw = $2 WHERE id = $1")
        .bind(id)
        .bind(raw)
        .execute(tx)
        .await?;
    Ok(())
}

/// Asks the gateway about unfinished attempts. Returns true if one was paid.
pub async fn recover(app: &Arc<App>, order_id: Uuid) -> Result<bool> {
    let open: Vec<(String, String)> = sqlx::query_as(
        "SELECT provider, provider_ref FROM payments
         WHERE order_id = $1 AND status = 'started' AND provider_ref IS NOT NULL",
    )
    .bind(order_id)
    .fetch_all(&app.db)
    .await?;
    for (provider, reference) in open {
        let Some(p) = find(app, &provider, &reference).await? else { continue };
        let outcome = match provider.as_str() {
            "bkash" => bkash::status(app, &reference).await?,
            _ => sslcommerz::status(app, &reference).await?,
        };
        if settle(app, &p, outcome).await? {
            return Ok(true);
        }
    }
    Ok(false)
}

pub fn back_to_order(app: &App, p: &Payment, paid: bool) -> Redirect {
    Redirect::to(&format!(
        "{}/order/{}?token={}&payment={}",
        app.cfg.public_url,
        p.number,
        p.access_token,
        if paid { "success" } else { "failed" }
    ))
}
