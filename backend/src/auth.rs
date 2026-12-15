use std::sync::Arc;

use anyhow::{Context, anyhow};
use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier, password_hash::SaltString};
use axum::{
    Json,
    extract::{FromRequestParts, Request, State},
    http::request::Parts,
    middleware::Next,
    response::Response,
};
use axum_extra::extract::{
    CookieJar,
    cookie::{Cookie, SameSite},
};
use redis::AsyncCommands;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use uuid::Uuid;

use crate::{
    App, Ctx, cart,
    error::{AppError, Result, bad, constraint_name},
    notify, wishlist,
};

const SESSION_COOKIE: &str = "pl_session";
const SESSION_DAYS: i64 = 30;

#[derive(Clone, Serialize, sqlx::FromRow)]
pub struct User {
    pub id: Uuid,
    pub email: String,
    pub name: String,
    pub phone: String,
    pub role: String,
}

pub struct MaybeUser(pub Option<User>);

pub fn random_token() -> String {
    rand::random::<[u8; 32]>().iter().map(|b| format!("{b:02x}")).collect()
}

pub fn cookie(app: &App, name: &'static str, value: String, days: i64) -> Cookie<'static> {
    Cookie::build((name, value))
        .path("/")
        .http_only(true)
        .same_site(SameSite::Lax)
        .secure(app.cfg.secure_cookies())
        .max_age(time::Duration::days(days))
        .build()
}

impl FromRequestParts<Arc<App>> for MaybeUser {
    type Rejection = AppError;
    async fn from_request_parts(parts: &mut Parts, app: &Arc<App>) -> Result<Self> {
        let jar = CookieJar::from_headers(&parts.headers);
        let Some(c) = jar.get(SESSION_COOKIE) else {
            return Ok(Self(None));
        };
        let id: Option<String> = app.redis.clone().get(format!("session:{}", c.value())).await?;
        let Some((id, version)) = id.as_deref().and_then(|s| {
            let (id, version) = s.split_once(':')?;
            Some((Uuid::parse_str(id).ok()?, version.parse::<i32>().ok()?))
        }) else {
            return Ok(Self(None));
        };
        let user = sqlx::query_as(
            "SELECT id, email, name, phone, role FROM users WHERE id = $1 AND session_version = $2",
        )
        .bind(id)
        .bind(version)
        .fetch_optional(&app.db)
        .await?;
        Ok(Self(user))
    }
}

impl FromRequestParts<Arc<App>> for User {
    type Rejection = AppError;
    async fn from_request_parts(parts: &mut Parts, app: &Arc<App>) -> Result<Self> {
        MaybeUser::from_request_parts(parts, app).await?.0.ok_or(AppError::Unauthorized)
    }
}

pub async fn require_admin(State(_): Ctx, user: User, req: Request, next: Next) -> Result<Response> {
    if user.role != "admin" {
        return Err(AppError::Forbidden);
    }
    Ok(next.run(req).await)
}

async fn hash(password: String) -> anyhow::Result<String> {
    tokio::task::spawn_blocking(move || {
        let salt =
            SaltString::encode_b64(&rand::random::<[u8; 16]>()).map_err(|e| anyhow!("{e}"))?;
        Ok(Argon2::default()
            .hash_password(password.as_bytes(), &salt)
            .map_err(|e| anyhow!("{e}"))?
            .to_string())
    })
    .await?
}

async fn verify(password: String, stored: String) -> anyhow::Result<bool> {
    Ok(tokio::task::spawn_blocking(move || {
        PasswordHash::new(&stored)
            .map(|h| Argon2::default().verify_password(password.as_bytes(), &h).is_ok())
            .unwrap_or(false)
    })
    .await?)
}

async fn start_session(
    app: &Arc<App>,
    jar: CookieJar,
    user: User,
) -> Result<(CookieJar, Json<Value>)> {
    let token = random_token();
    let version: i32 = sqlx::query_scalar("SELECT session_version FROM users WHERE id = $1")
        .bind(user.id)
        .fetch_one(&app.db)
        .await?;
    let _: () = app
        .redis
        .clone()
        .set_ex(
            format!("session:{token}"),
            format!("{}:{version}", user.id),
            SESSION_DAYS as u64 * 86400,
        )
        .await?;
    let jar = cart::merge_into_user(app, jar, user.id).await?;
    let jar = wishlist::merge_into_user(app, jar, user.id).await?;
    Ok((
        jar.add(cookie(app, SESSION_COOKIE, token, SESSION_DAYS)),
        Json(json!({ "user": user })),
    ))
}

#[derive(Deserialize)]
pub struct Register {
    name: String,
    email: String,
    #[serde(default)]
    phone: String,
    password: String,
}

pub async fn register(
    State(app): Ctx,
    jar: CookieJar,
    Json(b): Json<Register>,
) -> Result<(CookieJar, Json<Value>)> {
    let (name, email) = (b.name.trim(), b.email.trim());
    if name.is_empty() || name.len() > 200 {
        return bad("Enter your name.");
    }
    if !valid_email(email) {
        return bad("Enter a valid email address.");
    }
    if b.password.chars().count() < 8 || b.password.len() > 200 {
        return bad("Use a password of at least 8 characters.");
    }
    let phone = match b.phone.trim() {
        "" => String::new(),
        p => normalize_phone(p).ok_or_else(|| {
            AppError::BadRequest("Enter a valid mobile number, like 01712345678.".into())
        })?,
    };
    let user: User = sqlx::query_as(
        "INSERT INTO users (name, email, phone, password_hash) VALUES ($1, $2, $3, $4)
         RETURNING id, email, name, phone, role",
    )
    .bind(name)
    .bind(email)
    .bind(phone)
    .bind(hash(b.password).await?)
    .fetch_one(&app.db)
    .await
    .map_err(|e| match constraint_name(&e) {
        Some("users_email_key") => AppError::Conflict(
            "An account with this email already exists. Sign in instead.".into(),
        ),
        _ => e.into(),
    })?;
    start_session(&app, jar, user).await
}

#[derive(Deserialize)]
pub struct Login {
    email: String,
    password: String,
}

pub async fn login(
    State(app): Ctx,
    jar: CookieJar,
    Json(b): Json<Login>,
) -> Result<(CookieJar, Json<Value>)> {
    let email = b.email.trim().to_lowercase();
    if email.len() > 200 || b.password.len() > 200 {
        return bad("That email and password don't match.");
    }
    let mut redis = app.redis.clone();
    let key = format!("login:{email}");
    let tries: i64 = redis.incr(&key, 1).await?;
    if tries == 1 {
        let _: () = redis.expire(&key, 900).await?;
    }
    if tries > 10 {
        return Err(AppError::TooMany);
    }
    let row: Option<(Uuid, String)> =
        sqlx::query_as("SELECT id, password_hash FROM users WHERE lower(email) = $1")
            .bind(&email)
            .fetch_optional(&app.db)
            .await?;
    let ok = match &row {
        Some((_, h)) => verify(b.password, h.clone()).await?,
        None => {
            // Same work as a real check, so timing doesn't reveal who has an account.
            hash(b.password).await?;
            false
        }
    };
    let (true, Some((id, _))) = (ok, row) else {
        return bad("That email and password don't match.");
    };
    let _: () = redis.del(&key).await?;
    let user = sqlx::query_as("SELECT id, email, name, phone, role FROM users WHERE id = $1")
        .bind(id)
        .fetch_one(&app.db)
        .await?;
    start_session(&app, jar, user).await
}

pub async fn logout(State(app): Ctx, jar: CookieJar) -> Result<(CookieJar, Json<Value>)> {
    if let Some(c) = jar.get(SESSION_COOKIE) {
        let _: () = app.redis.clone().del(format!("session:{}", c.value())).await?;
    }
    Ok((jar.add(cookie(&app, SESSION_COOKIE, String::new(), 0)), Json(json!({ "ok": true }))))
}

#[derive(Deserialize)]
pub struct Forgot {
    email: String,
}

/// Always answers the same, so it can't be used to find out who has an account.
pub async fn forgot(State(app): Ctx, Json(b): Json<Forgot>) -> Result<Json<Value>> {
    if app.mailer.is_none() {
        return Err(AppError::Conflict("Password reset isn't available yet. Contact us for help.".into()));
    }
    let email = b.email.trim().to_lowercase();
    if !valid_email(&email) {
        return bad("Enter a valid email address.");
    }
    let mut redis = app.redis.clone();
    let key = format!("forgot:{email}");
    let tries: i64 = redis.incr(&key, 1).await?;
    if tries == 1 {
        let _: () = redis.expire(&key, 3600).await?;
    }
    if tries <= 3 {
        tokio::spawn(async move {
            if let Err(e) = send_reset(&app, &email).await {
                tracing::error!("sending a password reset: {e:#}");
            }
        });
    }
    Ok(Json(json!({ "ok": true })))
}

async fn send_reset(app: &App, email: &str) -> anyhow::Result<()> {
    let row: Option<(Uuid, String, String)> =
        sqlx::query_as("SELECT id, name, email FROM users WHERE lower(email) = $1")
            .bind(email)
            .fetch_optional(&app.db)
            .await?;
    let Some((id, name, to)) = row else { return Ok(()) };
    let token = random_token();
    let _: () = app
        .redis
        .clone()
        .set_ex(format!("reset:{token}"), id.to_string(), 1800)
        .await?;
    let body = format!(
        "Hello {name},\n\nChoose a new password here:\n{}/reset-password?token={token}\n\n\
         The link works once and expires in 30 minutes. If you didn't ask for it, ignore this email.\n\nPoshlover",
        app.cfg.public_url
    );
    notify::send_email(app, &to, "Reset your Poshlover password", &body).await
}

#[derive(Deserialize)]
pub struct Reset {
    token: String,
    password: String,
}

pub async fn reset(State(app): Ctx, Json(b): Json<Reset>) -> Result<Json<Value>> {
    if b.password.chars().count() < 8 || b.password.len() > 200 {
        return bad("Use a password of at least 8 characters.");
    }
    let id: Option<String> = app.redis.clone().get_del(format!("reset:{}", b.token)).await?;
    let Some(id) = id.and_then(|s| Uuid::parse_str(&s).ok()) else {
        return bad("This link has expired or was already used. Ask for a new one.");
    };
    let email: String = sqlx::query_scalar(
        "UPDATE users SET password_hash = $2, session_version = session_version + 1
         WHERE id = $1 RETURNING lower(email)",
    )
    .bind(id)
    .bind(hash(b.password).await?)
    .fetch_one(&app.db)
    .await?;
    let _: () = app.redis.clone().del(format!("login:{email}")).await?;
    Ok(Json(json!({ "ok": true })))
}

pub async fn me(MaybeUser(user): MaybeUser) -> Json<Value> {
    Json(json!({ "user": user }))
}

pub async fn create_admin(app: &App) -> anyhow::Result<()> {
    let email = std::env::var("ADMIN_EMAIL").context("ADMIN_EMAIL is not set")?;
    let password = std::env::var("ADMIN_PASSWORD").unwrap_or_default();
    anyhow::ensure!(password.len() >= 10, "ADMIN_PASSWORD must be at least 10 characters");
    sqlx::query(
        "INSERT INTO users (name, email, password_hash, role) VALUES ('Admin', $1, $2, 'admin')
         ON CONFLICT (lower(email))
         DO UPDATE SET password_hash = excluded.password_hash, role = 'admin',
             session_version = users.session_version + 1",
    )
    .bind(email.trim())
    .bind(hash(password).await?)
    .execute(&app.db)
    .await?;
    println!("Admin account ready: {email}");
    Ok(())
}

pub fn valid_email(e: &str) -> bool {
    e.len() <= 200
        && !e.contains(char::is_whitespace)
        && e.split_once('@').is_some_and(|(l, d)| {
            !l.is_empty()
                && !d.contains('@')
                && d.contains('.')
                && !d.starts_with('.')
                && !d.ends_with('.')
        })
}

/// Accepts 01712345678, +880 1712-345678 and similar; stores 01712345678.
pub fn normalize_phone(p: &str) -> Option<String> {
    let d: String = p.chars().filter(|c| !matches!(c, ' ' | '-' | '+')).collect();
    let d = d.strip_prefix("88").unwrap_or(&d);
    let b = d.as_bytes();
    (b.len() == 11 && b.iter().all(u8::is_ascii_digit) && d.starts_with("01") && b[2] >= b'3')
        .then(|| d.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn phones() {
        for p in ["01712345678", "+880 1712-345678", "8801712345678"] {
            assert_eq!(normalize_phone(p).as_deref(), Some("01712345678"));
        }
        for p in ["", "1712345678", "01212345678", "017123456789", "0171234567a"] {
            assert_eq!(normalize_phone(p), None, "{p}");
        }
    }

    #[test]
    fn emails() {
        assert!(valid_email("a@b.co"));
        for e in ["", "a", "a@b", "@b.co", "a b@c.co", "a@b@c.co"] {
            assert!(!valid_email(e), "{e}");
        }
    }
}
