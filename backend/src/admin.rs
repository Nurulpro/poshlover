use std::{collections::HashSet, sync::Arc};

use axum::{
    Json,
    extract::{Multipart, Path, Query, State},
};
use chrono::NaiveDate;
use serde::Deserialize;
use serde_json::{Value, json};
use uuid::Uuid;

use crate::{
    App, Ctx, catalog,
    error::{AppError, Result, bad, constraint_name},
    media, notify, orders, search,
};

const PAGE: i64 = 30;

#[derive(Deserialize, Default)]
#[serde(default)]
pub struct ListQuery {
    q: String,
    status: String,
    page: Option<i64>,
}

impl ListQuery {
    fn offset(&self) -> i64 {
        (self.page.unwrap_or(1).max(1) - 1).saturating_mul(PAGE)
    }
    fn pattern(&self) -> String {
        let q = self.q.trim().replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_");
        format!("%{q}%")
    }
}

pub async fn stats(State(app): Ctx) -> Result<Json<Value>> {
    Ok(Json(
        sqlx::query_scalar(
            "SELECT jsonb_build_object(
                'orders_today', (SELECT count(*) FROM orders WHERE status NOT IN ('cancelled', 'pending_payment')
                    AND created_at >= date_trunc('day', now(), 'Asia/Dhaka')),
                'sales_today', (SELECT coalesce(sum(total), 0) FROM orders WHERE status NOT IN ('cancelled', 'pending_payment')
                    AND created_at >= date_trunc('day', now(), 'Asia/Dhaka')),
                'to_pack', (SELECT count(*) FROM orders WHERE status = 'placed'),
                'refunds_due', (SELECT count(*) FROM orders WHERE payment_status = 'refund_due'),
                'reviews_waiting', (SELECT count(*) FROM reviews WHERE status = 'pending'),
                'courier_problems', (SELECT count(*) FROM orders WHERE status = 'shipped' AND courier_status IN
                    ('cancelled', 'partial_delivered', 'unknown', 'unknown_approval_pending', 'exceptional')),
                'low_stock', (SELECT coalesce(jsonb_agg(x), '[]') FROM (
                    SELECT p.id, p.name, v.size, v.color, v.stock
                    FROM variants v JOIN products p ON p.id = v.product_id
                    WHERE p.status = 'active' AND v.stock <= 3 ORDER BY v.stock, p.name LIMIT 12) x),
                'expiring', (SELECT coalesce(jsonb_agg(x), '[]') FROM (
                    SELECT p.id, p.name, v.size, v.color, v.stock, v.batch_no, v.expires_on
                    FROM variants v JOIN products p ON p.id = v.product_id
                    WHERE p.status = 'active' AND v.stock > 0 AND v.expires_on < current_date + 90
                    ORDER BY v.expires_on LIMIT 12) x))",
        )
        .fetch_one(&app.db)
        .await?,
    ))
}

pub async fn list_orders(State(app): Ctx, Query(q): Query<ListQuery>) -> Result<Json<Value>> {
    let filter = "($1 = '' OR status = $1 OR ($1 = 'refund_due' AND payment_status = 'refund_due')
                  OR ($1 = 'courier_problem' AND status = 'shipped' AND courier_status IN
                      ('cancelled', 'partial_delivered', 'unknown', 'unknown_approval_pending', 'exceptional')))
                  AND (number ILIKE $2 OR phone ILIKE $2 OR name ILIKE $2)";
    let items: Vec<Value> = sqlx::query_scalar(&format!(
        "SELECT jsonb_build_object('number', number, 'name', name, 'phone', phone, 'district', district,
            'status', status, 'payment_method', payment_method, 'payment_status', payment_status,
            'total', total, 'created_at', created_at, 'courier_status', courier_status)
         FROM orders WHERE {filter} ORDER BY created_at DESC LIMIT {PAGE} OFFSET $3"
    ))
    .bind(&q.status)
    .bind(q.pattern())
    .bind(q.offset())
    .fetch_all(&app.db)
    .await?;
    let total: i64 = sqlx::query_scalar(&format!("SELECT count(*) FROM orders WHERE {filter}"))
        .bind(&q.status)
        .bind(q.pattern())
        .fetch_one(&app.db)
        .await?;
    Ok(Json(json!({ "items": items, "total": total, "pages": (total + PAGE - 1) / PAGE })))
}

async fn order_id(app: &App, number: &str) -> Result<Uuid> {
    sqlx::query_scalar("SELECT id FROM orders WHERE number = $1")
        .bind(number)
        .fetch_optional(&app.db)
        .await?
        .ok_or(AppError::NotFound)
}

pub async fn get_order(State(app): Ctx, Path(number): Path<String>) -> Result<Json<Value>> {
    let id = order_id(&app, &number).await?;
    let mut order = orders::details(&app, id).await?;
    let payments: Vec<Value> = sqlx::query_scalar(
        "SELECT jsonb_build_object('provider', provider, 'provider_ref', provider_ref, 'txn_id', txn_id,
            'amount', amount, 'status', status, 'created_at', created_at,
            'risky', coalesce(raw->>'risk_level', '0') = '1')
         FROM payments WHERE order_id = $1 ORDER BY created_at DESC",
    )
    .bind(id)
    .fetch_all(&app.db)
    .await?;
    order["payments"] = json!(payments);
    let messages: Vec<Value> = sqlx::query_scalar(
        "SELECT jsonb_build_object('id', id, 'channel', channel, 'body', coalesce(nullif(subject, ''), body),
            'status', status, 'created_at', created_at)
         FROM messages WHERE order_id = $1 ORDER BY created_at",
    )
    .bind(id)
    .fetch_all(&app.db)
    .await?;
    order["messages"] = json!(messages);
    Ok(Json(order))
}

#[derive(Deserialize)]
pub struct SetStatus {
    status: String,
}

pub async fn set_status(
    State(app): Ctx,
    Path(number): Path<String>,
    Json(b): Json<SetStatus>,
) -> Result<Json<Value>> {
    let id = order_id(&app, &number).await?;
    let mut tx = app.db.begin().await?;
    let moved = if b.status == "cancelled" {
        // Abandoned payments never got a confirmation, so they get no cancellation either.
        let was: String = sqlx::query_scalar("SELECT status FROM orders WHERE id = $1 FOR UPDATE")
            .bind(id)
            .fetch_one(&mut *tx)
            .await?;
        let products = orders::cancel(&mut tx, id, false).await?;
        if products.is_some() && was != "pending_payment" {
            notify::order(&app, &mut tx, id, notify::Event::Cancelled).await?;
        }
        tx.commit().await?;
        let moved = products.is_some();
        orders::stock_changed(&app, products.unwrap_or_default());
        moved
    } else {
        let from = match b.status.as_str() {
            "packed" => "placed",
            "shipped" => "packed",
            "delivered" => "shipped",
            _ => return bad("Unknown status."),
        };
        // Cash on delivery is collected at the door.
        let n = sqlx::query(
            "UPDATE orders SET status = $2, payment_status = CASE
                 WHEN $2 = 'delivered' AND payment_method = 'cod' THEN 'paid' ELSE payment_status END
             WHERE id = $1 AND status = $3",
        )
        .bind(id)
        .bind(&b.status)
        .bind(from)
        .execute(&mut *tx)
        .await?
        .rows_affected();
        let event = match b.status.as_str() {
            "shipped" => Some(notify::Event::Shipped),
            "delivered" => Some(notify::Event::Delivered),
            _ => None,
        };
        if let Some(event) = event.filter(|_| n == 1) {
            notify::order(&app, &mut tx, id, event).await?;
        }
        tx.commit().await?;
        n == 1
    };
    if !moved {
        return Err(AppError::Conflict(
            "This order has moved on since you opened it. Reload to see its current status.".into(),
        ));
    }
    get_order(State(app), Path(number)).await
}

pub async fn mark_refunded(State(app): Ctx, Path(number): Path<String>) -> Result<Json<Value>> {
    let mut tx = app.db.begin().await?;
    let id: Option<Uuid> = sqlx::query_scalar(
        "UPDATE orders SET payment_status = 'refunded'
         WHERE number = $1 AND payment_status = 'refund_due' RETURNING id",
    )
    .bind(&number)
    .fetch_optional(&mut *tx)
    .await?;
    if let Some(id) = id {
        notify::order(&app, &mut tx, id, notify::Event::Refunded).await?;
    }
    tx.commit().await?;
    get_order(State(app), Path(number)).await
}

pub async fn list_products(State(app): Ctx, Query(q): Query<ListQuery>) -> Result<Json<Value>> {
    let filter = "($1 = '' OR p.status = $1) AND (p.name ILIKE $2 OR p.brand ILIKE $2 OR EXISTS
                  (SELECT 1 FROM variants v WHERE v.product_id = p.id AND v.sku ILIKE $2))";
    let items: Vec<Value> = sqlx::query_scalar(&format!(
        "SELECT jsonb_build_object('id', p.id, 'name', p.name, 'brand', p.brand, 'status', p.status,
            'category', c.name,
            'stock', (SELECT coalesce(sum(stock), 0) FROM variants v WHERE v.product_id = p.id),
            'price', (SELECT min(price) FROM variants v WHERE v.product_id = p.id),
            'image', (SELECT $3::text || key FROM product_images i WHERE i.product_id = p.id ORDER BY position LIMIT 1))
         FROM products p JOIN categories c ON c.id = p.category_id
         WHERE {filter} ORDER BY p.created_at DESC, p.name LIMIT {PAGE} OFFSET $4"
    ))
    .bind(&q.status)
    .bind(q.pattern())
    .bind(&app.media.base_url)
    .bind(q.offset())
    .fetch_all(&app.db)
    .await?;
    let total: i64 = sqlx::query_scalar(&format!("SELECT count(*) FROM products p WHERE {filter}"))
        .bind(&q.status)
        .bind(q.pattern())
        .fetch_one(&app.db)
        .await?;
    Ok(Json(json!({ "items": items, "total": total, "pages": (total + PAGE - 1) / PAGE })))
}

pub async fn get_product(State(app): Ctx, Path(id): Path<Uuid>) -> Result<Json<Value>> {
    Ok(Json(catalog::load(&app, "id", &id.to_string(), true).await?))
}

#[derive(Deserialize)]
pub struct ProductInput {
    pub name: String,
    #[serde(default)]
    pub slug: String,
    #[serde(default)]
    pub brand: String,
    #[serde(default)]
    pub description: String,
    pub category_id: Uuid,
    pub status: String,
    #[serde(default)]
    pub attributes: Value,
    pub variants: Vec<VariantInput>,
    #[serde(default)]
    pub images: Vec<ImageInput>,
}

#[derive(Deserialize, Default)]
#[serde(default)]
pub struct VariantInput {
    pub id: Option<Uuid>,
    pub sku: String,
    pub size: String,
    pub color: String,
    pub color_hex: String,
    pub color_family: String,
    pub price: i32,
    pub compare_at_price: Option<i32>,
    pub stock: i32,
    /// Stock shown when the form was opened. Saving applies the difference, so
    /// orders placed while someone is editing aren't undone.
    pub stock_was: i32,
    pub batch_no: String,
    pub expires_on: Option<NaiveDate>,
}

#[derive(Deserialize)]
pub struct ImageInput {
    pub key: String,
    #[serde(default)]
    pub alt: String,
    #[serde(default)]
    pub color: String,
}

fn slugify(s: &str) -> String {
    s.to_lowercase()
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|w| !w.is_empty())
        .collect::<Vec<_>>()
        .join("-")
}

fn check(p: &ProductInput) -> Result<String> {
    if p.name.trim().is_empty() {
        return bad("Enter a product name.");
    }
    let slug = slugify(if p.slug.trim().is_empty() { &p.name } else { &p.slug });
    if slug.is_empty() {
        return bad("Enter a web address for this product using English letters.");
    }
    if !matches!(p.status.as_str(), "draft" | "active" | "archived") {
        return bad("Choose a status.");
    }
    if p.variants.is_empty() {
        return bad("Add at least one option with a price and stock.");
    }
    if p.status == "active" && p.images.is_empty() {
        return bad("Add at least one photo before publishing.");
    }
    let (mut skus, mut options) = (HashSet::new(), HashSet::new());
    for v in &p.variants {
        if v.sku.trim().is_empty() {
            return bad("Every option needs an SKU.");
        }
        if v.price <= 0 {
            return bad(format!("{}: enter a price above zero.", v.sku));
        }
        if v.compare_at_price.is_some_and(|c| c <= v.price) {
            return bad(format!("{}: the old price must be higher than the price.", v.sku));
        }
        if v.stock < 0 {
            return bad(format!("{}: stock can't be negative.", v.sku));
        }
        if !skus.insert(v.sku.trim()) {
            return bad(format!("SKU {} is used twice.", v.sku));
        }
        if !options.insert((v.size.trim(), v.color.trim())) {
            return bad("Two options have the same size and colour.");
        }
    }
    Ok(slug)
}

/// Creates or updates a product with all its options and photos.
pub async fn save(app: &Arc<App>, id: Option<Uuid>, p: ProductInput) -> Result<Uuid> {
    let slug = check(&p)?;
    let explain = |e: sqlx::Error| -> AppError {
        AppError::Conflict(match constraint_name(&e) {
            Some("products_slug_key") => "Another product already uses this web address.".into(),
            Some("variants_sku_key") => "One of these SKUs belongs to another product.".into(),
            Some("variants_stock_check") => {
                "Some of this stock sold while you were editing. Reload and set the stock again.".into()
            }
            Some("products_category_id_fkey") => "Choose a category.".into(),
            _ => return e.into(),
        })
    };
    let mut tx = app.db.begin().await?;
    let mut old_slug: Option<String> = None;
    let sql = match id {
        Some(id) => {
            old_slug = sqlx::query_scalar("SELECT slug FROM products WHERE id = $1 FOR UPDATE")
                .bind(id)
                .fetch_optional(&mut *tx)
                .await?;
            if old_slug.is_none() {
                return Err(AppError::NotFound);
            }
            "UPDATE products SET slug = $2, name = $3, brand = $4, description = $5,
                 category_id = $6, status = $7, attributes = $8, updated_at = now()
             WHERE id = $1"
        }
        None => {
            "INSERT INTO products (id, slug, name, brand, description, category_id, status, attributes)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)"
        }
    };
    let id = id.unwrap_or_else(Uuid::new_v4);
    sqlx::query(sql)
        .bind(id)
        .bind(&slug)
        .bind(p.name.trim())
        .bind(p.brand.trim())
        .bind(p.description.trim())
        .bind(p.category_id)
        .bind(&p.status)
        .bind(if p.attributes.is_object() { p.attributes.clone() } else { json!({}) })
        .execute(&mut *tx)
        .await
        .map_err(explain)?;

    let keep: Vec<Uuid> = p.variants.iter().filter_map(|v| v.id).collect();
    sqlx::query("DELETE FROM variants WHERE product_id = $1 AND id <> ALL($2)")
        .bind(id)
        .bind(&keep)
        .execute(&mut *tx)
        .await?;
    for (i, v) in p.variants.iter().enumerate() {
        let sql = if v.id.is_some() {
            "UPDATE variants SET sku = $2, size = $3, color = $4, color_hex = $5, color_family = $6,
                 price = $7, compare_at_price = $8, stock = stock + $9, batch_no = $10,
                 expires_on = $11, position = $12
             WHERE product_id = $1 AND id = $13"
        } else {
            "INSERT INTO variants (product_id, sku, size, color, color_hex, color_family, price,
                 compare_at_price, stock, batch_no, expires_on, position, id)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)"
        };
        sqlx::query(sql)
            .bind(id)
            .bind(v.sku.trim())
            .bind(v.size.trim())
            .bind(v.color.trim())
            .bind(v.color_hex.trim())
            .bind(v.color_family.trim())
            .bind(v.price)
            .bind(v.compare_at_price)
            .bind(if v.id.is_some() { v.stock - v.stock_was } else { v.stock })
            .bind(v.batch_no.trim())
            .bind(v.expires_on)
            .bind(i as i32)
            .bind(v.id.unwrap_or_else(Uuid::new_v4))
            .execute(&mut *tx)
            .await
            .map_err(explain)?;
    }
    sqlx::query("DELETE FROM product_images WHERE product_id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    for (i, img) in p.images.iter().enumerate() {
        sqlx::query(
            "INSERT INTO product_images (product_id, key, alt, color, position) VALUES ($1, $2, $3, $4, $5)",
        )
        .bind(id)
        .bind(&img.key)
        .bind(if img.alt.trim().is_empty() { p.name.trim() } else { img.alt.trim() })
        .bind(img.color.trim())
        .bind(i as i32)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;

    if let Err(e) = search::index(app, &[id]).await {
        tracing::warn!("updating search: {e:#}");
    }
    let mut tags = vec!["products".to_string(), format!("product:{slug}")];
    tags.extend(old_slug.filter(|s| *s != slug).map(|s| format!("product:{s}")));
    app.revalidate(tags);
    Ok(id)
}

pub async fn create_product(State(app): Ctx, Json(p): Json<ProductInput>) -> Result<Json<Value>> {
    let id = save(&app, None, p).await?;
    get_product(State(app), Path(id)).await
}

pub async fn update_product(
    State(app): Ctx,
    Path(id): Path<Uuid>,
    Json(p): Json<ProductInput>,
) -> Result<Json<Value>> {
    save(&app, Some(id), p).await?;
    get_product(State(app), Path(id)).await
}

#[derive(Deserialize)]
pub struct CategoryInput {
    name: String,
    department: String,
}

pub async fn create_category(State(app): Ctx, Json(c): Json<CategoryInput>) -> Result<Json<Value>> {
    let slug = slugify(&c.name);
    // These two are the department pages.
    if slug.is_empty() || slug == "fashion" || slug == "beauty" {
        return bad("Choose a different category name, using English letters.");
    }
    if !matches!(c.department.as_str(), "fashion" | "beauty") {
        return bad("Choose a department.");
    }
    let row = sqlx::query_scalar(
        "INSERT INTO categories (slug, name, department, position)
         VALUES ($1, $2, $3, (SELECT coalesce(max(position), 0) + 1 FROM categories))
         RETURNING jsonb_build_object('id', id, 'slug', slug, 'name', name, 'department', department)",
    )
    .bind(slug)
    .bind(c.name.trim())
    .bind(c.department)
    .fetch_one(&app.db)
    .await
    .map_err(|e| match constraint_name(&e) {
        Some("categories_slug_key") => AppError::Conflict("That category already exists.".into()),
        _ => e.into(),
    })?;
    app.revalidate(vec!["categories".into()]);
    Ok(Json(row))
}

pub async fn upload(State(app): Ctx, mut form: Multipart) -> Result<Json<Value>> {
    let too_big = || AppError::BadRequest("That photo is over 8 MB. Choose a smaller one.".into());
    let Some(field) = form.next_field().await.map_err(|_| too_big())? else {
        return bad("Choose a photo.");
    };
    let body = field.bytes().await.map_err(|_| too_big())?;
    let Some((ext, mime)) = media::sniff(&body) else {
        return bad("Use a JPG, PNG or WebP photo.");
    };
    let key = format!("products/{}.{ext}", Uuid::new_v4());
    app.media.put(&key, body, mime).await?;
    Ok(Json(json!({ "key": key, "url": format!("{}{key}", app.media.base_url) })))
}

#[cfg(test)]
mod tests {
    use super::slugify;

    #[test]
    fn slugs() {
        assert_eq!(slugify("  Rose & Oud: Lip Tint (Nº2) "), "rose-oud-lip-tint-n-2");
        assert_eq!(slugify("শাড়ি"), "");
    }
}
