use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, HeaderValue, header},
    response::IntoResponse,
};
use serde_json::{Value, json};

use crate::{
    App, Ctx,
    error::{AppError, Result},
};

/// Builds one product as JSON. `$1` is the image base URL; `$2` adds the
/// fields only staff should see. Expired batches count as out of stock.
pub const PRODUCT_JSON: &str = "
    jsonb_build_object(
        'id', p.id, 'slug', p.slug, 'name', p.name, 'brand', p.brand,
        'description', p.description, 'status', p.status, 'attributes', p.attributes,
        'rating', (SELECT round(avg(r.rating), 1) FROM reviews r
                   WHERE r.product_id = p.id AND r.status = 'approved'),
        'review_count', (SELECT count(*) FROM reviews r
                         WHERE r.product_id = p.id AND r.status = 'approved'),
        'created_at', extract(epoch FROM p.created_at)::bigint,
        'category', jsonb_build_object(
            'id', c.id, 'slug', c.slug, 'name', c.name, 'department', c.department),
        'images', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                'key', i.key, 'url', $1::text || i.key, 'alt', i.alt, 'color', i.color)
                ORDER BY i.position)
            FROM product_images i WHERE i.product_id = p.id), '[]'),
        'variants', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                'id', v.id, 'sku', v.sku, 'size', v.size, 'color', v.color,
                'color_hex', v.color_hex, 'color_family', v.color_family,
                'price', v.price, 'compare_at_price', v.compare_at_price,
                'stock', CASE WHEN v.expires_on <= current_date THEN 0 ELSE v.stock END)
                || CASE WHEN $2::bool THEN jsonb_build_object(
                    'stock', v.stock, 'batch_no', v.batch_no, 'expires_on', v.expires_on)
                   ELSE '{}'::jsonb END
                ORDER BY v.position)
            FROM variants v WHERE v.product_id = p.id), '[]'))
    FROM products p JOIN categories c ON c.id = p.category_id";

/// `column` is always a literal from our own code, never user input.
pub async fn load(app: &App, column: &'static str, value: &str, staff: bool) -> Result<Value> {
    sqlx::query_scalar(&format!(
        "SELECT {PRODUCT_JSON} WHERE p.{column}::text = $3 AND ($2 OR p.status = 'active')"
    ))
    .bind(&app.media.base_url)
    .bind(staff)
    .bind(value)
    .fetch_optional(&app.db)
    .await?
    .ok_or(AppError::NotFound)
}

pub async fn product(State(app): Ctx, Path(slug): Path<String>) -> Result<Json<Value>> {
    Ok(Json(load(&app, "slug", &slug, false).await?))
}

pub async fn categories(State(app): Ctx) -> Result<Json<Vec<Value>>> {
    Ok(Json(
        sqlx::query_scalar(
            "SELECT jsonb_build_object('id', id, 'slug', slug, 'name', name, 'department', department)
             FROM categories ORDER BY department DESC, position, name",
        )
        .fetch_all(&app.db)
        .await?,
    ))
}

pub async fn sitemap(State(app): Ctx) -> Result<Json<Value>> {
    let products: Vec<Value> = sqlx::query_scalar(
        "SELECT jsonb_build_object('slug', slug, 'updated_at', updated_at)
         FROM products WHERE status = 'active' ORDER BY created_at DESC LIMIT 45000",
    )
    .fetch_all(&app.db)
    .await?;
    Ok(Json(json!({ "products": products })))
}

pub async fn media(State(app): Ctx, Path(key): Path<String>) -> Result<impl IntoResponse> {
    let body = app.media.get(&key).await.ok_or(AppError::NotFound)?;
    let (_, mime) = crate::media::sniff(&body).ok_or(AppError::NotFound)?;
    let mut h = HeaderMap::new();
    h.insert(header::CONTENT_TYPE, HeaderValue::from_static(mime));
    h.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("public, max-age=31536000, immutable"),
    );
    Ok((h, body))
}
