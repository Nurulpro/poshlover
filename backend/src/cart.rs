use std::{collections::HashMap, sync::Arc};

use axum::{Json, extract::State};
use axum_extra::extract::CookieJar;
use redis::AsyncCommands;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use uuid::Uuid;

use crate::{
    App, Ctx,
    auth::{MaybeUser, User, cookie, random_token},
    error::{AppError, Result, bad},
};

const CART_COOKIE: &str = "pl_cart";
const CART_DAYS: i64 = 30;
const MAX_QTY: i32 = 10;
const MAX_LINES: usize = 50;

fn user_key(id: Uuid) -> String {
    format!("cart:user:{id}")
}

pub fn key(user: &Option<User>, jar: &CookieJar) -> Option<String> {
    match user {
        Some(u) => Some(user_key(u.id)),
        None => jar
            .get(CART_COOKIE)
            .filter(|c| !c.value().is_empty())
            .map(|c| format!("cart:guest:{}", c.value())),
    }
}

/// Moves what a guest picked into their account when they sign in.
pub async fn merge_into_user(app: &Arc<App>, jar: CookieJar, user: Uuid) -> Result<CookieJar> {
    let Some(guest) = key(&None, &jar) else { return Ok(jar) };
    let mut redis = app.redis.clone();
    let items: HashMap<String, i32> = redis.hgetall(&guest).await?;
    if !items.is_empty() {
        let dest = user_key(user);
        let items: Vec<(String, i32)> = items.into_iter().collect();
        let _: () = redis.hset_multiple(&dest, &items).await?;
        let _: () = redis.expire(&dest, CART_DAYS * 86400).await?;
        let _: () = redis.del(&guest).await?;
    }
    Ok(jar.add(cookie(app, CART_COOKIE, String::new(), 0)))
}

#[derive(Serialize, sqlx::FromRow)]
pub struct Line {
    pub variant_id: Uuid,
    pub product_id: Uuid,
    pub name: String,
    pub slug: String,
    pub sku: String,
    pub size: String,
    pub color: String,
    pub price: i32,
    pub compare_at_price: Option<i32>,
    pub stock: i32,
    #[serde(skip)]
    pub image_key: String,
    #[sqlx(default)]
    pub image: String,
    #[sqlx(default)]
    pub qty: i32,
}

pub async fn lines(app: &App, key: Option<&str>) -> Result<Vec<Line>> {
    let Some(key) = key else { return Ok(vec![]) };
    let items: HashMap<String, i32> = app.redis.clone().hgetall(key).await?;
    let ids: Vec<Uuid> = items.keys().filter_map(|k| k.parse().ok()).collect();
    if ids.is_empty() {
        return Ok(vec![]);
    }
    let mut lines: Vec<Line> = sqlx::query_as(
        "SELECT v.id AS variant_id, p.id AS product_id, p.name, p.slug, v.sku, v.size, v.color,
                v.price, v.compare_at_price,
                CASE WHEN v.expires_on <= current_date THEN 0 ELSE v.stock END AS stock,
                coalesce((SELECT i.key FROM product_images i WHERE i.product_id = p.id
                          ORDER BY (i.color = v.color) DESC, i.position LIMIT 1), '') AS image_key
         FROM variants v JOIN products p ON p.id = v.product_id
         WHERE v.id = ANY($1) AND p.status = 'active'
         ORDER BY p.name, v.position",
    )
    .bind(&ids)
    .fetch_all(&app.db)
    .await?;
    for l in &mut lines {
        l.qty = items[&l.variant_id.to_string()];
        if !l.image_key.is_empty() {
            l.image = format!("{}{}", app.media.base_url, l.image_key);
        }
    }
    Ok(lines)
}

pub fn subtotal(lines: &[Line]) -> i32 {
    lines.iter().map(|l| l.price * l.qty).sum()
}

async fn body(app: &App, key: Option<&str>) -> Result<Json<Value>> {
    let lines = lines(app, key).await?;
    Ok(Json(json!({
        "subtotal": subtotal(&lines),
        "count": lines.iter().map(|l| l.qty).sum::<i32>(),
        "lines": lines,
    })))
}

pub async fn show(
    State(app): Ctx,
    MaybeUser(user): MaybeUser,
    jar: CookieJar,
) -> Result<Json<Value>> {
    body(&app, key(&user, &jar).as_deref()).await
}

#[derive(Deserialize)]
pub struct Item {
    variant_id: Uuid,
    qty: i32,
}

/// Adds to whatever is already in the cart.
pub async fn add(
    State(app): Ctx,
    MaybeUser(user): MaybeUser,
    mut jar: CookieJar,
    Json(item): Json<Item>,
) -> Result<(CookieJar, Json<Value>)> {
    if !(1..=MAX_QTY).contains(&item.qty) {
        return bad("Choose a quantity between 1 and 10.");
    }
    let stock: i32 = sqlx::query_scalar(
        "SELECT CASE WHEN v.expires_on <= current_date THEN 0 ELSE v.stock END
         FROM variants v JOIN products p ON p.id = v.product_id
         WHERE v.id = $1 AND p.status = 'active'",
    )
    .bind(item.variant_id)
    .fetch_optional(&app.db)
    .await?
    .ok_or(AppError::NotFound)?;

    let key = match key(&user, &jar) {
        Some(k) => k,
        None => {
            let token = random_token();
            jar = jar.add(cookie(&app, CART_COOKIE, token.clone(), CART_DAYS));
            format!("cart:guest:{token}")
        }
    };
    let field = item.variant_id.to_string();
    let mut redis = app.redis.clone();
    let have: Option<i32> = redis.hget(&key, &field).await?;
    let count: usize = redis.hlen(&key).await?;
    if have.is_none() && count >= MAX_LINES {
        return bad("Your bag is full. Remove something first.");
    }
    let have = have.unwrap_or(0);
    let limit = stock.min(MAX_QTY);
    if limit == 0 {
        return Err(AppError::Conflict("This option just sold out.".into()));
    }
    if have + item.qty > limit {
        return Err(AppError::Conflict(if have > 0 {
            format!("You can have up to {limit} of these, and {have} are already in your bag.")
        } else {
            format!("Only {limit} available.")
        }));
    }
    let _: () = redis.hset(&key, &field, have + item.qty).await?;
    let _: () = redis.expire(&key, CART_DAYS * 86400).await?;
    let body = body(&app, Some(&key)).await?;
    Ok((jar, body))
}

/// Sets an exact quantity; zero removes the line.
pub async fn set(
    State(app): Ctx,
    MaybeUser(user): MaybeUser,
    jar: CookieJar,
    Json(item): Json<Item>,
) -> Result<Json<Value>> {
    if !(0..=MAX_QTY).contains(&item.qty) {
        return bad("Choose a quantity between 1 and 10.");
    }
    let key = key(&user, &jar);
    if let Some(key) = &key {
        let field = item.variant_id.to_string();
        let mut redis = app.redis.clone();
        if item.qty == 0 {
            let _: () = redis.hdel(key, field).await?;
        } else if redis.hexists(key, &field).await? {
            let _: () = redis.hset(key, field, item.qty).await?;
        }
    }
    body(&app, key.as_deref()).await
}
