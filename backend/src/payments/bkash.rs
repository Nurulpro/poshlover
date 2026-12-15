//! bKash Tokenized Checkout (v1.2.0-beta), used without saved agreements.
//! No money moves until we call `execute` after the customer enters their PIN.

use anyhow::{Context, Result, bail};
use axum::{
    extract::{Query, State},
    response::Redirect,
};
use redis::AsyncCommands;
use serde::Deserialize;
use serde_json::{Value, json};

use super::{Outcome, back_to_order, find, settle, sslcommerz::number};
use crate::{App, Ctx, config::Bkash, error, orders::Order};

const TOKEN_KEY: &str = "bkash:token";

fn cfg(app: &App) -> Result<&Bkash> {
    app.cfg.bkash.as_ref().context("bKash is not configured")
}

/// Tokens last an hour and bKash limits how often new ones are issued.
async fn token(app: &App) -> Result<String> {
    let mut redis = app.redis.clone();
    if let Some(t) = redis.get::<_, Option<String>>(TOKEN_KEY).await? {
        return Ok(t);
    }
    let c = cfg(app)?;
    let res: Value = app
        .http
        .post(format!("{}/tokenized/checkout/token/grant", c.base_url))
        .header("username", &c.username)
        .header("password", &c.password)
        .json(&json!({ "app_key": c.app_key, "app_secret": c.app_secret }))
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    let Some(t) = res["id_token"].as_str() else {
        bail!("bKash refused a token: {}", res["statusMessage"]);
    };
    let ttl = number(&res["expires_in"]).unwrap_or(3600.0) as u64;
    let _: () = redis.set_ex(TOKEN_KEY, t, ttl.saturating_sub(300).max(60)).await?;
    Ok(t.into())
}

async fn call(app: &App, path: &str, body: Value) -> Result<Value> {
    let c = cfg(app)?;
    let res = app
        .http
        .post(format!("{}/tokenized/checkout/{path}", c.base_url))
        .header("authorization", token(app).await?)
        .header("x-app-key", &c.app_key)
        .json(&body)
        .send()
        .await?;
    if res.status() == 401 {
        let _: () = app.redis.clone().del(TOKEN_KEY).await?;
    }
    Ok(res.error_for_status()?.json().await?)
}

pub async fn create(app: &App, o: &Order) -> Result<(String, String)> {
    let res = call(
        app,
        "create",
        json!({
            "mode": "0011",
            "payerReference": o.phone,
            "callbackURL": format!("{}/api/payments/bkash/callback", app.cfg.public_url),
            "amount": format!("{}.00", o.total),
            "currency": "BDT",
            "intent": "sale",
            "merchantInvoiceNumber": o.number,
        }),
    )
    .await?;
    match (res["paymentID"].as_str(), res["bkashURL"].as_str()) {
        (Some(id), Some(url)) => Ok((id.into(), url.into())),
        _ => bail!("bKash refused the payment: {}", res["statusMessage"]),
    }
}

fn outcome(res: Value) -> Result<Outcome> {
    if res["transactionStatus"] != "Completed" {
        return Ok(Outcome::Failed(res));
    }
    Ok(Outcome::Paid {
        txn_id: res["trxID"].as_str().unwrap_or_default().into(),
        amount: number(&res["amount"]).context("bKash sent no amount")?,
        raw: res,
    })
}

pub async fn status(app: &App, payment_id: &str) -> Result<Outcome> {
    let res = call(app, "payment/status", json!({ "paymentID": payment_id })).await?;
    outcome(res)
}

async fn execute(app: &App, payment_id: &str) -> Result<Outcome> {
    match call(app, "execute", json!({ "paymentID": payment_id })).await {
        Ok(res) if res["transactionStatus"] == "Completed" => outcome(res),
        // A timeout or "already executed" can still mean the money moved, so ask.
        Ok(res) => {
            tracing::warn!("bKash execute: {}", res["statusMessage"]);
            status(app, payment_id).await
        }
        Err(e) => {
            tracing::warn!("bKash execute: {e:#}");
            status(app, payment_id).await
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Callback {
    #[serde(rename = "paymentID")]
    payment_id: String,
    status: String,
}

pub async fn callback(State(app): Ctx, Query(q): Query<Callback>) -> error::Result<Redirect> {
    let Some(p) = find(&app, "bkash", &q.payment_id).await? else {
        return Ok(Redirect::to(&app.cfg.public_url));
    };
    if p.status == "paid" {
        return Ok(back_to_order(&app, &p, true));
    }
    // If the order was cancelled meanwhile, stop here so nothing is charged.
    if p.order_status != "pending_payment" || q.status != "success" {
        return Ok(back_to_order(&app, &p, false));
    }
    let result = match execute(&app, &q.payment_id).await {
        Ok(o) => settle(&app, &p, o).await,
        Err(e) => Err(e),
    };
    let paid = result.unwrap_or_else(|e| {
        tracing::error!("{}: confirming payment: {e:#}", p.number);
        false
    });
    Ok(back_to_order(&app, &p, paid))
}
