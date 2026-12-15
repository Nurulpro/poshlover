//! Reviews come only from delivered orders and appear once staff approve them.

use std::io::Cursor;

use axum::{
    Json,
    extract::{Multipart, Path, Query, State},
};
use image::{DynamicImage, ImageDecoder, ImageReader, Limits, codecs::jpeg::JpegEncoder};
use redis::AsyncCommands;
use serde::Deserialize;
use serde_json::{Value, json};
use uuid::Uuid;

use crate::{
    Ctx,
    auth::MaybeUser,
    error::{AppError, Result, bad, constraint_name},
    orders::{self, Access},
};

const PAGE: i64 = 10;
const MAX_PHOTOS: usize = 4;

/// Re-encodes a phone photo. This drops hidden data such as the GPS position
/// of the customer's home, and keeps files small.
fn clean_photo(bytes: &[u8]) -> anyhow::Result<Vec<u8>> {
    let mut reader = ImageReader::new(Cursor::new(bytes)).with_guessed_format()?;
    let mut limits = Limits::default();
    limits.max_image_width = Some(12_000);
    limits.max_image_height = Some(12_000);
    limits.max_alloc = Some(300 * 1024 * 1024);
    reader.limits(limits);
    let mut decoder = reader.into_decoder()?;
    let orientation = decoder.orientation()?;
    let mut img = DynamicImage::from_decoder(decoder)?;
    img.apply_orientation(orientation);
    if img.width() > 1600 || img.height() > 1600 {
        img = img.resize(1600, 1600, image::imageops::FilterType::Triangle);
    }
    let mut out = Vec::new();
    img.to_rgb8().write_with_encoder(JpegEncoder::new_with_quality(&mut out, 82))?;
    Ok(out)
}

async fn delivered(
    app: &crate::App,
    number: &str,
    a: &Access,
    user: &Option<crate::auth::User>,
) -> Result<orders::Order> {
    let order = orders::authorized(app, number, &a.token, user).await?;
    if order.status != "delivered" {
        return Err(AppError::Conflict("You can review this once it has been delivered.".into()));
    }
    Ok(order)
}

pub async fn upload(
    State(app): Ctx,
    MaybeUser(user): MaybeUser,
    Path(number): Path<String>,
    Query(a): Query<Access>,
    mut form: Multipart,
) -> Result<Json<Value>> {
    let order = delivered(&app, &number, &a, &user).await?;
    let key = format!("review_photos:{}", order.id);
    let mut redis = app.redis.clone();
    let count: usize = redis.scard(&key).await?;
    if count >= 30 {
        return Err(AppError::TooMany);
    }
    let too_big = || AppError::BadRequest("That photo is over 10 MB. Choose a smaller one.".into());
    let Some(field) = form.next_field().await.map_err(|_| too_big())? else {
        return bad("Choose a photo.");
    };
    let body = field.bytes().await.map_err(|_| too_big())?;
    if crate::media::sniff(&body).is_none() {
        return bad("Use a JPG, PNG or WebP photo.");
    }
    let photo = tokio::task::spawn_blocking(move || clean_photo(&body)).await?.map_err(|e| {
        tracing::info!("review photo refused: {e:#}");
        AppError::BadRequest("We couldn't read that photo. Try another one.".into())
    })?;
    let file = format!("reviews/{}.jpg", Uuid::new_v4());
    app.media.put(&file, photo.into(), "image/jpeg").await?;
    let _: () = redis.sadd(&key, &file).await?;
    let _: () = redis.expire(&key, 86400).await?;
    Ok(Json(json!({ "key": file, "url": format!("{}{file}", app.media.base_url) })))
}

#[derive(Deserialize)]
pub struct Input {
    product_id: Uuid,
    rating: i32,
    #[serde(default)]
    body: String,
    #[serde(default)]
    photos: Vec<String>,
}

pub async fn create(
    State(app): Ctx,
    MaybeUser(user): MaybeUser,
    Path(number): Path<String>,
    Query(a): Query<Access>,
    Json(b): Json<Input>,
) -> Result<Json<Value>> {
    let order = delivered(&app, &number, &a, &user).await?;
    if !(1..=5).contains(&b.rating) {
        return bad("Choose a rating from 1 to 5 stars.");
    }
    if b.body.chars().count() > 2000 {
        return bad("Keep your review under 2,000 characters.");
    }
    if b.photos.len() > MAX_PHOTOS {
        return bad("Add up to 4 photos.");
    }
    let bought: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM order_items i JOIN variants v ON v.id = i.variant_id
                        WHERE i.order_id = $1 AND v.product_id = $2)",
    )
    .bind(order.id)
    .bind(b.product_id)
    .fetch_one(&app.db)
    .await?;
    if !bought {
        return Err(AppError::NotFound);
    }
    for p in &b.photos {
        // Only photos uploaded for this order, never an arbitrary file name.
        let ours: bool =
            app.redis.clone().sismember(format!("review_photos:{}", order.id), p).await?;
        if !ours {
            return bad("Add your photos again.");
        }
    }
    // First name only: reviews are public.
    let name = order.name.split_whitespace().next().unwrap_or("Customer");
    sqlx::query(
        "INSERT INTO reviews (product_id, order_id, name, rating, body, photos) VALUES ($1, $2, $3, $4, $5, $6)",
    )
    .bind(b.product_id)
    .bind(order.id)
    .bind(name)
    .bind(b.rating)
    .bind(b.body.trim())
    .bind(&b.photos)
    .execute(&app.db)
    .await
    .map_err(|e| match constraint_name(&e) {
        Some("reviews_order_id_product_id_key") => {
            AppError::Conflict("You've already reviewed this item.".into())
        }
        _ => e.into(),
    })?;
    Ok(Json(json!({ "ok": true })))
}

#[derive(Deserialize)]
pub struct Page {
    page: Option<i64>,
}

impl Page {
    fn offset(&self, size: i64) -> i64 {
        (self.page.unwrap_or(1).clamp(1, 100_000) - 1) * size
    }
}

const PHOTO_URLS: &str = "(SELECT coalesce(jsonb_agg($2::text || k), '[]') FROM unnest(r.photos) k)";

pub async fn public(
    State(app): Ctx,
    Path(slug): Path<String>,
    Query(q): Query<Page>,
) -> Result<Json<Value>> {
    let from = "FROM reviews r JOIN products p ON p.id = r.product_id
                WHERE p.slug = $1 AND p.status = 'active' AND r.status = 'approved'";
    let items: Vec<Value> = sqlx::query_scalar(&format!(
        "SELECT jsonb_build_object('id', r.id, 'name', r.name, 'rating', r.rating, 'body', r.body,
            'photos', {PHOTO_URLS}, 'reply', r.reply, 'created_at', r.created_at)
         {from} ORDER BY r.created_at DESC LIMIT {PAGE} OFFSET $3"
    ))
    .bind(&slug)
    .bind(&app.media.base_url)
    .bind(q.offset(PAGE))
    .fetch_all(&app.db)
    .await?;
    let stars: Value = sqlx::query_scalar(&format!(
        "SELECT coalesce(jsonb_object_agg(rating, n), '{{}}') FROM (SELECT r.rating, count(*) AS n {from} GROUP BY 1) x"
    ))
    .bind(&slug)
    .fetch_one(&app.db)
    .await?;
    let total: i64 = stars.as_object().into_iter().flatten().filter_map(|(_, n)| n.as_i64()).sum();
    Ok(Json(json!({ "items": items, "stars": stars, "total": total, "pages": (total + PAGE - 1) / PAGE })))
}

#[derive(Deserialize)]
pub struct AdminQuery {
    #[serde(default)]
    status: String,
    #[serde(flatten)]
    page: PageText,
}

// Flattened query values arrive as text.
#[derive(Deserialize)]
struct PageText {
    page: Option<String>,
}

pub async fn admin_list(State(app): Ctx, Query(q): Query<AdminQuery>) -> Result<Json<Value>> {
    let page = Page { page: q.page.page.and_then(|p| p.parse().ok()) };
    let items: Vec<Value> = sqlx::query_scalar(&format!(
        "SELECT jsonb_build_object('id', r.id, 'name', r.name, 'rating', r.rating, 'body', r.body,
            'photos', {PHOTO_URLS}, 'reply', r.reply, 'status', r.status, 'created_at', r.created_at,
            'order', o.number, 'product', p.name, 'slug', p.slug)
         FROM reviews r JOIN products p ON p.id = r.product_id JOIN orders o ON o.id = r.order_id
         WHERE r.status = $1 ORDER BY r.created_at DESC LIMIT 30 OFFSET $3"
    ))
    .bind(&q.status)
    .bind(&app.media.base_url)
    .bind(page.offset(30))
    .fetch_all(&app.db)
    .await?;
    let total: i64 = sqlx::query_scalar("SELECT count(*) FROM reviews WHERE status = $1")
        .bind(&q.status)
        .fetch_one(&app.db)
        .await?;
    Ok(Json(json!({ "items": items, "total": total, "pages": (total + 29) / 30 })))
}

#[derive(Deserialize)]
pub struct Decision {
    status: String,
    #[serde(default)]
    reply: String,
}

pub async fn decide(
    State(app): Ctx,
    Path(id): Path<Uuid>,
    Json(b): Json<Decision>,
) -> Result<Json<Value>> {
    if !matches!(b.status.as_str(), "pending" | "approved" | "hidden") {
        return bad("Unknown status.");
    }
    if b.reply.chars().count() > 1000 {
        return bad("Keep the reply under 1,000 characters.");
    }
    let product: Uuid = sqlx::query_scalar(
        "UPDATE reviews SET status = $2, reply = $3 WHERE id = $1 RETURNING product_id",
    )
    .bind(id)
    .bind(&b.status)
    .bind(b.reply.trim())
    .fetch_optional(&app.db)
    .await?
    .ok_or(AppError::NotFound)?;
    // The rating is part of the product page and of search results.
    orders::stock_changed(&app, vec![product]);
    Ok(Json(json!({ "ok": true })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn photos_are_shrunk_and_stripped() -> anyhow::Result<()> {
        let mut jpg = Vec::new();
        DynamicImage::new_rgb8(2000, 1000).to_rgb8().write_with_encoder(JpegEncoder::new(&mut jpg))?;
        // An EXIF block saying "rotate 90 degrees", as phones write.
        let exif = b"Exif\0\0II*\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0\x06\0\0\0\0\0\0\0";
        let mut with_exif = jpg[..2].to_vec();
        with_exif.extend([0xFF, 0xE1]);
        with_exif.extend(((exif.len() + 2) as u16).to_be_bytes());
        with_exif.extend(exif);
        with_exif.extend(&jpg[2..]);

        let out = clean_photo(&with_exif)?;
        let img = image::load_from_memory(&out)?;
        if (img.width(), img.height()) != (800, 1600) {
            return Err(anyhow::anyhow!("{}x{}", img.width(), img.height()));
        }
        assert!(!out.windows(4).any(|w| w == b"Exif"));
        assert!(clean_photo(b"\xFF\xD8\xFFnot a photo").is_err());
        Ok(())
    }
}
