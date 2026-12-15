//! SSLCommerz hosted checkout (v4). Callbacks are only a hint: an order is
//! marked paid after asking SSLCommerz directly.

use std::collections::HashMap;

use anyhow::{Context, Result, bail};
use axum::{
    Form,
    extract::{Path, State},
    response::{IntoResponse, Redirect, Response},
};
use serde_json::{Value, json};

use super::{Outcome, back_to_order, find, settle};
use crate::{App, Ctx, config::SslCommerz, error, orders::Order};

fn cfg(app: &App) -> Result<&SslCommerz> {
    app.cfg.sslcommerz.as_ref().context("SSLCommerz is not configured")
}

/// Their tran_id field holds 30 characters at most.
pub fn new_reference() -> String {
    let hex: String = rand::random::<[u8; 12]>().iter().map(|b| format!("{b:02x}")).collect();
    format!("PL{hex}")
}

pub async fn create(app: &App, o: &Order, reference: &str) -> Result<String> {
    let c = cfg(app)?;
    let callback = |event: &str| format!("{}/api/payments/sslcommerz/{event}", app.cfg.public_url);
    let total = format!("{}.00", o.total);
    let (success, fail, cancel, ipn) =
        (callback("success"), callback("fail"), callback("cancel"), callback("ipn"));
    let form = [
        ("store_id", c.store_id.as_str()),
        ("store_passwd", &c.password),
        ("total_amount", &total),
        ("currency", "BDT"),
        ("tran_id", reference),
        ("success_url", &success),
        ("fail_url", &fail),
        ("cancel_url", &cancel),
        ("ipn_url", &ipn),
        ("cus_name", &o.name),
        ("cus_email", &o.email),
        ("cus_phone", &o.phone),
        ("cus_add1", &o.address),
        ("cus_city", &o.district),
        ("cus_postcode", "1000"),
        ("cus_country", "Bangladesh"),
        ("shipping_method", "Courier"),
        ("num_of_item", "1"),
        ("ship_name", &o.name),
        ("ship_add1", &o.address),
        ("ship_area", &o.area),
        ("ship_city", &o.district),
        ("ship_postcode", "1000"),
        ("ship_country", "Bangladesh"),
        ("product_name", &o.number),
        ("product_category", "Fashion and beauty"),
        ("product_profile", "physical-goods"),
    ];
    let res: Value = app
        .http
        .post(format!("{}/gwprocess/v4/api.php", c.base_url))
        .form(&form)
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    match res["GatewayPageURL"].as_str() {
        Some(url) if res["status"] == "SUCCESS" && !url.is_empty() => Ok(url.into()),
        _ => bail!("SSLCommerz refused the session: {}", res["failedreason"]),
    }
}

/// Looks a payment up by our own reference.
pub async fn status(app: &App, reference: &str) -> Result<Outcome> {
    let c = cfg(app)?;
    let res: Value = app
        .http
        .get(format!("{}/validator/api/merchantTransIDvalidationAPI.php", c.base_url))
        .query(&[
            ("tran_id", reference),
            ("store_id", &c.store_id),
            ("store_passwd", &c.password),
            ("format", "json"),
        ])
        .send()
        .await
        .and_then(|r| r.error_for_status())
        // The address holds the store password, so keep it out of the logs.
        .map_err(|e| e.without_url())?
        .json()
        .await
        .map_err(|e| e.without_url())?;
    if res["APIConnect"] != "DONE" {
        bail!("SSLCommerz lookup failed: {}", res["APIConnect"]);
    }
    // One reference can have several tries under it; any valid one counts.
    let paid = res["element"].as_array().into_iter().flatten().find(|e| {
        matches!(e["status"].as_str(), Some("VALID" | "VALIDATED"))
            && e["tran_id"] == reference
            && e["currency_type"].as_str().unwrap_or("BDT") == "BDT"
    });
    Ok(match paid {
        Some(e) => Outcome::Paid {
            txn_id: e["bank_tran_id"].as_str().unwrap_or_default().into(),
            amount: number(&e["amount"]).context("SSLCommerz sent no amount")?,
            raw: e.clone(),
        },
        None => Outcome::Failed(json!({ "lookup": res })),
    })
}

/// Gateways send amounts as either numbers or strings.
pub fn number(v: &Value) -> Option<f64> {
    v.as_f64().or_else(|| v.as_str()?.trim().parse().ok())
}

/// Receives the customer's return (success, fail, cancel) and the
/// server-to-server notification (ipn).
pub async fn callback(
    State(app): Ctx,
    Path(event): Path<String>,
    Form(form): Form<HashMap<String, String>>,
) -> error::Result<Response> {
    let reference = form.get("tran_id").map(String::as_str).unwrap_or_default();
    let Some(p) = find(&app, "sslcommerz", reference).await? else {
        return Ok(match event.as_str() {
            "ipn" => error::AppError::NotFound.into_response(),
            _ => Redirect::to(&app.cfg.public_url).into_response(),
        });
    };
    let result = match status(&app, reference).await {
        Ok(outcome) => settle(&app, &p, outcome).await,
        Err(e) => Err(e),
    };
    if event == "ipn" {
        result?; // an error status makes SSLCommerz send it again
        return Ok("OK".into_response());
    }
    let paid = result.unwrap_or_else(|e| {
        tracing::error!("{}: confirming payment: {e:#}", p.number);
        false
    });
    Ok(back_to_order(&app, &p, paid).into_response())
}
