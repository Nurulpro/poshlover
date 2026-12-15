//! Saved products: in the database for accounts, in Valkey for guests.

use std::sync::Arc;

use axum::{
    Json,
    extract::{Path, State},
};
use axum_extra::extract::CookieJar;
use redis::AsyncCommands;
use serde_json::{Value, json};
use uuid::Uuid;

use crate::{
    App, Ctx,
    auth::{MaybeUser, User, cookie, random_token},
    error::{Result, bad},
    search,
};

const COOKIE: &str = "pl_wish";
const DAYS: i64 = 90;
const MAX: usize = 200;

fn guest_key(jar: &CookieJar) -> Option<String> {
    jar.get(COOKIE).filter(|c| !c.value().is_empty()).map(|c| format!("wish:{}", c.value()))
}

/// Newest first.
async fn ids(app: &App, user: &Option<User>, jar: &CookieJar) -> Result<Vec<Uuid>> {
    if let Some(u) = user {
        return Ok(sqlx::query_scalar(
            "SELECT product_id FROM wishlist WHERE user_id = $1 ORDER BY created_at DESC",
        )
        .bind(u.id)
        .fetch_all(&app.db)
        .await?);
    }
    let Some(key) = guest_key(jar) else { return Ok(vec![]) };
    let saved: Vec<String> = app.redis.clone().zrevrange(key, 0, -1).await?;
    Ok(saved.iter().filter_map(|s| s.parse().ok()).collect())
}

pub async fn list_ids(
    State(app): Ctx,
    MaybeUser(user): MaybeUser,
    jar: CookieJar,
) -> Result<Json<Vec<Uuid>>> {
    Ok(Json(ids(&app, &user, &jar).await?))
}

pub async fn list(State(app): Ctx, MaybeUser(user): MaybeUser, jar: CookieJar) -> Result<Json<Vec<Value>>> {
    Ok(Json(search::cards(&app, &ids(&app, &user, &jar).await?).await?))
}

pub async fn add(
    State(app): Ctx,
    MaybeUser(user): MaybeUser,
    mut jar: CookieJar,
    Path(id): Path<Uuid>,
) -> Result<(CookieJar, Json<Value>)> {
    if ids(&app, &user, &jar).await?.len() >= MAX {
        return bad("Your wishlist is full. Remove something first.");
    }
    let exists: bool =
        sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM products WHERE id = $1 AND status = 'active')")
            .bind(id)
            .fetch_one(&app.db)
            .await?;
    if !exists {
        return Err(crate::error::AppError::NotFound);
    }
    match &user {
        Some(u) => {
            sqlx::query("INSERT INTO wishlist (user_id, product_id) VALUES ($1, $2) ON CONFLICT DO NOTHING")
                .bind(u.id)
                .bind(id)
                .execute(&app.db)
                .await?;
        }
        None => {
            let key = match guest_key(&jar) {
                Some(k) => k,
                None => {
                    let token = random_token();
                    jar = jar.add(cookie(&app, COOKIE, token.clone(), DAYS));
                    format!("wish:{token}")
                }
            };
            let mut redis = app.redis.clone();
            let _: () = redis.zadd(&key, id.to_string(), chrono::Utc::now().timestamp_millis()).await?;
            let _: () = redis.expire(&key, DAYS * 86400).await?;
        }
    }
    Ok((jar, Json(json!({ "ok": true }))))
}

pub async fn remove(
    State(app): Ctx,
    MaybeUser(user): MaybeUser,
    jar: CookieJar,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>> {
    if let Some(u) = &user {
        sqlx::query("DELETE FROM wishlist WHERE user_id = $1 AND product_id = $2")
            .bind(u.id)
            .bind(id)
            .execute(&app.db)
            .await?;
    } else if let Some(key) = guest_key(&jar) {
        let _: () = app.redis.clone().zrem(key, id.to_string()).await?;
    }
    Ok(Json(json!({ "ok": true })))
}

/// Keeps what a guest saved when they sign in.
pub async fn merge_into_user(app: &Arc<App>, jar: CookieJar, user: Uuid) -> Result<CookieJar> {
    let Some(key) = guest_key(&jar) else { return Ok(jar) };
    let saved = ids(app, &None, &jar).await?;
    sqlx::query(
        "INSERT INTO wishlist (user_id, product_id)
         SELECT $1, p.id FROM products p WHERE p.id = ANY($2) ON CONFLICT DO NOTHING",
    )
    .bind(user)
    .bind(&saved)
    .execute(&app.db)
    .await?;
    let _: () = app.redis.clone().del(key).await?;
    Ok(jar.add(cookie(app, COOKIE, String::new(), 0)))
}
