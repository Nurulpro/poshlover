//! Texts and emails. Order updates go through the `messages` table and are
//! retried; one-time codes and reset links are sent straight away.

use std::{fmt::Write as _, sync::Arc, time::Duration};

use anyhow::{Context, Result, bail};
use lettre::{AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor};
use sqlx::PgConnection;
use uuid::Uuid;

use crate::{App, config::Config};

const MAX_ATTEMPTS: i32 = 5;

pub struct Mailer {
    /// None prints emails to the log instead (SMTP_URL=log).
    smtp: Option<AsyncSmtpTransport<Tokio1Executor>>,
    from: String,
}

impl Mailer {
    pub fn new(cfg: &Config) -> Result<Option<Self>> {
        let Some(url) = &cfg.smtp_url else { return Ok(None) };
        let smtp = match url.as_str() {
            "log" => None,
            url => Some(
                AsyncSmtpTransport::<Tokio1Executor>::from_url(url)
                    .context("SMTP_URL is not valid")?
                    .timeout(Some(Duration::from_secs(20)))
                    .build(),
            ),
        };
        cfg.mail_from
            .parse::<lettre::message::Mailbox>()
            .context("MAIL_FROM must look like: Shop <hello@example.com>")?;
        Ok(Some(Self { smtp, from: cfg.mail_from.clone() }))
    }
}

pub async fn send_email(app: &App, to: &str, subject: &str, body: &str) -> Result<()> {
    let mailer = app.mailer.as_ref().context("email is not set up")?;
    let Some(smtp) = &mailer.smtp else {
        tracing::info!("EMAIL to {to}: {subject}\n{body}");
        return Ok(());
    };
    let message = Message::builder()
        .from(mailer.from.parse()?)
        .to(to.parse()?)
        .subject(subject)
        .header(lettre::message::header::ContentType::TEXT_PLAIN)
        .body(body.to_string())?;
    smtp.send(message).await?;
    Ok(())
}

fn percent_encode(s: &str) -> String {
    s.bytes().fold(String::new(), |mut out, b| {
        if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) {
            out.push(b as char);
        } else {
            let _ = write!(out, "%{b:02X}");
        }
        out
    })
}

/// Fills a template in one pass, so message text can't add placeholders of its own.
fn fill(template: &str, to: &str, text: &str, id: &str, escape: impl Fn(&str) -> String) -> String {
    let mut out = String::new();
    let mut rest = template;
    while let Some(start) = rest.find('{') {
        out.push_str(&rest[..start]);
        rest = &rest[start..];
        let found = [("{to}", to), ("{text}", text), ("{id}", id)]
            .into_iter()
            .find(|(name, _)| rest.starts_with(name));
        match found {
            Some((name, value)) => {
                out.push_str(&escape(value));
                rest = &rest[name.len()..];
            }
            None => {
                out.push('{');
                rest = &rest[1..];
            }
        }
    }
    out + rest
}

/// Works with any provider that takes a GET link or a JSON POST; see SMS_URL in .env.example.
pub async fn send_sms(app: &App, to: &str, text: &str) -> Result<()> {
    let cfg = app.cfg.sms.as_ref().context("SMS is not set up")?;
    if cfg.url == "log" {
        tracing::info!("SMS to {to}: {text}");
        return Ok(());
    }
    let id = Uuid::new_v4().simple().to_string()[..20].to_string();
    let to = format!("88{to}");
    let url = fill(&cfg.url, &to, text, &id, percent_encode);
    let mut req = match &cfg.body {
        Some(body) => {
            let json = |s: &str| {
                let quoted = serde_json::Value::from(s).to_string();
                quoted[1..quoted.len() - 1].to_string()
            };
            app.http
                .post(url)
                .header("content-type", "application/json")
                .body(fill(body, &to, text, &id, json))
        }
        None => app.http.get(url),
    };
    if let Some(auth) = &cfg.auth {
        req = req.header("authorization", auth);
    }
    // The address can hold the API key, so it must stay out of the logs.
    let res = req.send().await.map_err(|e| e.without_url())?;
    let status = res.status();
    let body = res.text().await.map_err(|e| e.without_url())?;
    // Many providers answer 200 even when they refuse a message.
    if !status.is_success() || !cfg.ok.as_ref().is_none_or(|ok| body.contains(ok)) {
        bail!("SMS provider answered {status}: {}", body.chars().take(200).collect::<String>());
    }
    Ok(())
}

#[derive(Clone, Copy, PartialEq)]
pub enum Event {
    Placed,
    Shipped,
    Delivered,
    Cancelled,
    Refunded,
}

#[derive(sqlx::FromRow)]
struct Order {
    number: String,
    access_token: String,
    payment_method: String,
    payment_status: String,
    name: String,
    phone: String,
    email: String,
    address: String,
    area: String,
    district: String,
    discount: i32,
    coupon_code: Option<String>,
    shipping: i32,
    total: i32,
    tracking_code: Option<String>,
}

/// Queues the customer's messages as part of the change they describe, so
/// neither can happen without the other.
pub async fn order(app: &App, tx: &mut PgConnection, id: Uuid, event: Event) -> Result<()> {
    if app.cfg.sms.is_none() && app.mailer.is_none() {
        return Ok(());
    }
    let o: Order = sqlx::query_as("SELECT * FROM orders WHERE id = $1").bind(id).fetch_one(&mut *tx).await?;
    let link = format!("{}/order/{}?token={}", app.cfg.public_url, o.number, o.access_token);
    let cash = o.payment_method == "cod" && o.payment_status == "unpaid";
    // Plain letters only: one taka sign would double the price of a text.
    let (subject, line) = match event {
        Event::Placed if cash => {
            (format!("Order {} is placed", o.number), format!("order {} is placed. Pay Tk {} on delivery.", o.number, o.total))
        }
        Event::Placed => {
            (format!("Order {} is placed", o.number), format!("order {} is placed. We received Tk {}.", o.number, o.total))
        }
        Event::Shipped => (
            format!("Order {} is on its way", o.number),
            format!(
                "order {} is on its way.{}",
                o.number,
                if cash { format!(" Keep Tk {} ready.", o.total) } else { String::new() }
            ),
        ),
        Event::Delivered => (
            "How was your order?".into(),
            format!("order {} has arrived. Tell other shoppers how it was. It takes a minute.", o.number),
        ),
        Event::Cancelled => (
            format!("Order {} is cancelled", o.number),
            format!(
                "order {} is cancelled.{}",
                o.number,
                if o.payment_status == "refund_due" { format!(" We will refund Tk {}.", o.total) } else { String::new() }
            ),
        ),
        Event::Refunded => (
            format!("Refund sent for order {}", o.number),
            format!("we refunded Tk {} for order {}.", o.total, o.number),
        ),
    };
    // The customer is holding the parcel; a text would only cost money.
    if app.cfg.sms.is_some() && event != Event::Delivered {
        queue(tx, id, "sms", &o.phone, "", &format!("Poshlover: {line} {link}")).await?;
    }
    if app.mailer.is_some() && !o.email.is_empty() {
        let mut first = line.clone();
        first[..1].make_ascii_uppercase();
        let mut body = format!("Hello {},\n\n{first}\n", o.name);
        if event == Event::Placed {
            let items: Vec<(String, String, String, i32, i32)> = sqlx::query_as(
                "SELECT name, color, size, price, qty FROM order_items WHERE order_id = $1 ORDER BY name, sku",
            )
            .bind(id)
            .fetch_all(&mut *tx)
            .await?;
            body.push('\n');
            for (name, color, size, price, qty) in items {
                let option = [color, size].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(", ");
                writeln!(body, "{qty} x {name} ({option}): Tk {}", price * qty)?;
            }
            if o.discount > 0 {
                writeln!(body, "Discount ({}): -Tk {}", o.coupon_code.as_deref().unwrap_or_default(), o.discount)?;
            }
            writeln!(body, "Delivery: Tk {}\nTotal: Tk {}", o.shipping, o.total)?;
            writeln!(body, "\nDelivering to:\n{}\n{}\n{}, {}", o.phone, o.address, o.area, o.district)?;
        }
        if let (Event::Shipped, Some(code)) = (event, &o.tracking_code) {
            writeln!(body, "\nSteadfast tracking code: {code}")?;
        }
        let label = if event == Event::Delivered { "Write a review" } else { "See your order" };
        write!(body, "\n{label}: {link}\n\nPoshlover")?;
        queue(tx, id, "email", &o.email, &subject, &body).await?;
    }
    Ok(())
}

async fn queue(tx: &mut PgConnection, id: Uuid, channel: &str, to: &str, subject: &str, body: &str) -> Result<()> {
    sqlx::query("INSERT INTO messages (order_id, channel, recipient, subject, body) VALUES ($1, $2, $3, $4, $5)")
        .bind(id)
        .bind(channel)
        .bind(to)
        .bind(subject)
        .bind(body)
        .execute(tx)
        .await?;
    Ok(())
}

#[derive(sqlx::FromRow)]
struct Queued {
    id: Uuid,
    channel: String,
    recipient: String,
    subject: String,
    body: String,
    attempts: i32,
}

pub async fn worker(app: Arc<App>) {
    loop {
        match send_next(&app).await {
            Ok(true) => continue,
            Ok(false) => {}
            Err(e) => tracing::error!("message queue: {e:#}"),
        }
        tokio::time::sleep(Duration::from_secs(3)).await;
    }
}

async fn send_next(app: &App) -> Result<bool> {
    // Claiming pushes the next try into the future, so a crash here only delays it.
    let Some(m) = sqlx::query_as::<_, Queued>(
        "UPDATE messages SET attempts = attempts + 1,
             next_at = now() + interval '1 minute' * power(3, attempts)
         WHERE id = (SELECT id FROM messages WHERE status = 'queued' AND next_at <= now()
                     ORDER BY next_at LIMIT 1 FOR UPDATE SKIP LOCKED)
         RETURNING id, channel, recipient, subject, body, attempts",
    )
    .fetch_optional(&app.db)
    .await?
    else {
        return Ok(false);
    };
    let sent = match m.channel.as_str() {
        "sms" => send_sms(app, &m.recipient, &m.body).await,
        _ => send_email(app, &m.recipient, &m.subject, &m.body).await,
    };
    let status = match sent {
        Ok(()) => "sent",
        Err(e) if m.attempts >= MAX_ATTEMPTS => {
            tracing::error!("gave up on {} {}: {e:#}", m.channel, m.id);
            "failed"
        }
        Err(e) => {
            tracing::warn!("{} {} will be retried: {e:#}", m.channel, m.id);
            "queued"
        }
    };
    sqlx::query("UPDATE messages SET status = $2 WHERE id = $1").bind(m.id).bind(status).execute(&app.db).await?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sms_templates() {
        let url = fill("https://x/?n={to}&m={text}", "8801", "Tk 5 & {id}", "ID", percent_encode);
        assert_eq!(url, "https://x/?n=8801&m=Tk%205%20%26%20%7Bid%7D");
        let body = fill(r#"{"to":"{to}","t":"{text}","i":"{id}"}"#, "8801", "a{to}", "ID", str::to_string);
        assert_eq!(body, r#"{"to":"8801","t":"a{to}","i":"ID"}"#);
    }
}
