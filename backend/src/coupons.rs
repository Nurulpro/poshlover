use axum::{
    Json,
    extract::{Path, State},
};
use axum_extra::extract::CookieJar;
use chrono::NaiveDate;
use redis::AsyncCommands;
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::PgConnection;
use uuid::Uuid;

use crate::{
    Ctx,
    auth::MaybeUser,
    cart,
    error::{AppError, Result, bad, constraint_name},
};

#[derive(Debug, PartialEq)]
pub struct Applied {
    pub id: Uuid,
    pub code: String,
    pub discount: i32,
    pub free_delivery: bool,
}

#[derive(sqlx::FromRow)]
struct Coupon {
    id: Uuid,
    code: String,
    kind: String,
    value: i32,
    max_discount: Option<i32>,
    min_subtotal: i32,
    max_uses: Option<i32>,
    per_customer: Option<i32>,
    active: bool,
    early: bool,
    ended: bool,
}

fn discount(kind: &str, value: i32, max: Option<i32>, subtotal: i32) -> i32 {
    match kind {
        "percent" => {
            let off = (i64::from(subtotal) * i64::from(value) / 100) as i32;
            max.map_or(off, |m| off.min(m))
        }
        "fixed" => value.min(subtotal),
        _ => 0,
    }
}

/// 1234567 as 12,34,567, the way the site writes prices.
fn grouped(n: i32) -> String {
    let s = n.to_string();
    let (mut head, tail) = s.split_at(s.len().saturating_sub(3));
    let mut parts = vec![tail];
    while !head.is_empty() {
        let (rest, pair) = head.split_at(head.len().saturating_sub(2));
        parts.push(pair);
        head = rest;
    }
    parts.reverse();
    parts.join(",")
}

/// Works out what a code is worth. With `lock`, other checkouts using the same
/// code wait for this one, so a limit can't be passed by ordering at once.
pub async fn evaluate(
    db: &mut PgConnection,
    code: &str,
    subtotal: i32,
    phone: &str,
    user: Option<Uuid>,
    lock: bool,
) -> Result<Applied> {
    let refuse = |m: String| Err(AppError::Conflict(m));
    let today = "(now() AT TIME ZONE 'Asia/Dhaka')::date";
    let c: Option<Coupon> = sqlx::query_as(&format!(
        "SELECT *, coalesce(starts_on > {today}, false) AS early, coalesce(ends_on < {today}, false) AS ended
         FROM coupons WHERE code = $1 {}",
        if lock { "FOR UPDATE" } else { "" }
    ))
    .bind(code.trim().to_uppercase())
    .fetch_optional(&mut *db)
    .await?;
    let Some(c) = c.filter(|c| c.active && !c.early) else {
        return refuse("We don't recognise that code.".into());
    };
    if c.ended {
        return refuse(format!("{} has ended.", c.code));
    }
    if subtotal < c.min_subtotal {
        return refuse(format!("{} works on orders of ৳{} or more.", c.code, grouped(c.min_subtotal)));
    }
    // Cancelled orders give their use back.
    let (uses, mine): (i64, i64) = sqlx::query_as(
        "SELECT count(*), count(*) FILTER (WHERE phone = $2 OR user_id = $3)
         FROM orders WHERE coupon_id = $1 AND status <> 'cancelled'",
    )
    .bind(c.id)
    .bind(phone)
    .bind(user)
    .fetch_one(&mut *db)
    .await?;
    if c.max_uses.is_some_and(|m| uses >= i64::from(m)) {
        return refuse(format!("{} has been fully used.", c.code));
    }
    if c.per_customer.is_some_and(|m| mine >= i64::from(m)) {
        return refuse(format!("You've already used {}.", c.code));
    }
    Ok(Applied {
        id: c.id,
        discount: discount(&c.kind, c.value, c.max_discount, subtotal),
        free_delivery: c.kind == "free_delivery",
        code: c.code,
    })
}

#[derive(Deserialize)]
pub struct Check {
    code: String,
}

/// Shows what a code does to the current bag. Checkout decides again for real.
pub async fn check(
    State(app): Ctx,
    MaybeUser(user): MaybeUser,
    jar: CookieJar,
    Json(b): Json<Check>,
) -> Result<Json<Value>> {
    let Some(key) = cart::key(&user, &jar) else {
        return bad("Your bag is empty.");
    };
    let mut redis = app.redis.clone();
    let tries_key = format!("coupon_tries:{key}");
    let tries: i64 = redis.incr(&tries_key, 1).await?;
    if tries == 1 {
        let _: () = redis.expire(&tries_key, 900).await?;
    }
    if tries > 20 {
        return Err(AppError::TooMany);
    }
    let subtotal = cart::subtotal(&cart::lines(&app, Some(&key)).await?);
    let mut db = app.db.acquire().await?;
    let a = evaluate(&mut db, &b.code, subtotal, "", user.map(|u| u.id), false).await?;
    Ok(Json(json!({ "code": a.code, "discount": a.discount, "free_delivery": a.free_delivery })))
}

pub async fn list(State(app): Ctx) -> Result<Json<Vec<Value>>> {
    Ok(Json(
        sqlx::query_scalar(
            "SELECT to_jsonb(c) || jsonb_build_object(
                'uses', count(o.id), 'sales', coalesce(sum(o.total), 0), 'given', coalesce(sum(o.discount), 0))
             FROM coupons c LEFT JOIN orders o
               ON o.coupon_id = c.id AND o.status NOT IN ('cancelled', 'pending_payment')
             GROUP BY c.id ORDER BY c.active DESC, c.created_at DESC",
        )
        .fetch_all(&app.db)
        .await?,
    ))
}

#[derive(Deserialize)]
pub struct Input {
    code: String,
    kind: String,
    #[serde(default)]
    value: i32,
    max_discount: Option<i32>,
    #[serde(default)]
    min_subtotal: i32,
    starts_on: Option<NaiveDate>,
    ends_on: Option<NaiveDate>,
    max_uses: Option<i32>,
    per_customer: Option<i32>,
    active: bool,
}

async fn save(app: &crate::App, id: Option<Uuid>, b: Input) -> Result<()> {
    let code = b.code.trim().to_uppercase();
    if !(3..=20).contains(&code.len()) || !code.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-') {
        return bad("Use 3 to 20 English letters, numbers or hyphens for the code.");
    }
    match b.kind.as_str() {
        "percent" if !(1..=100).contains(&b.value) => return bad("Enter a percentage from 1 to 100."),
        "fixed" if b.value < 1 => return bad("Enter how many taka to take off."),
        "percent" | "fixed" | "free_delivery" => {}
        _ => return bad("Choose what the code does."),
    }
    if b.min_subtotal < 0 || [b.max_discount, b.max_uses, b.per_customer].into_iter().flatten().any(|n| n < 1) {
        return bad("Limits must be 1 or more. Leave a limit empty if there is none.");
    }
    if let (Some(s), Some(e)) = (b.starts_on, b.ends_on)
        && e < s
    {
        return bad("The last day can't be before the first day.");
    }
    let free = b.kind == "free_delivery";
    let sql = if id.is_some() {
        "UPDATE coupons SET code = $2, kind = $3, value = $4, max_discount = $5, min_subtotal = $6,
             starts_on = $7, ends_on = $8, max_uses = $9, per_customer = $10, active = $11 WHERE id = $1"
    } else {
        "INSERT INTO coupons (id, code, kind, value, max_discount, min_subtotal, starts_on, ends_on,
             max_uses, per_customer, active) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)"
    };
    let n = sqlx::query(sql)
        .bind(id.unwrap_or_else(Uuid::new_v4))
        .bind(code)
        .bind(&b.kind)
        .bind(if free { 0 } else { b.value })
        .bind(b.max_discount.filter(|_| b.kind == "percent"))
        .bind(b.min_subtotal)
        .bind(b.starts_on)
        .bind(b.ends_on)
        .bind(b.max_uses)
        .bind(b.per_customer)
        .bind(b.active)
        .execute(&app.db)
        .await
        .map_err(|e| match constraint_name(&e) {
            Some("coupons_code_key") => AppError::Conflict("That code already exists.".into()),
            _ => e.into(),
        })?
        .rows_affected();
    if n == 0 { Err(AppError::NotFound) } else { Ok(()) }
}

pub async fn create(State(app): Ctx, Json(b): Json<Input>) -> Result<Json<Vec<Value>>> {
    save(&app, None, b).await?;
    list(State(app)).await
}

pub async fn update(State(app): Ctx, Path(id): Path<Uuid>, Json(b): Json<Input>) -> Result<Json<Vec<Value>>> {
    save(&app, Some(id), b).await?;
    list(State(app)).await
}

#[cfg(test)]
mod tests {
    use super::{discount, grouped};

    #[test]
    fn grouping() {
        assert_eq!([390, 1650, 99999, 1234567].map(grouped).join(" "), "390 1,650 99,999 12,34,567");
    }

    #[test]
    fn discounts() {
        assert_eq!(discount("percent", 10, None, 1655), 165);
        assert_eq!(discount("percent", 50, Some(300), 1650), 300);
        assert_eq!(discount("percent", 100, None, 2_000_000_000), 2_000_000_000);
        assert_eq!(discount("fixed", 500, None, 390), 390);
        assert_eq!(discount("free_delivery", 0, None, 390), 0);
    }
}
