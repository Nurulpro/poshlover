//! Demo catalogue, so the shop has something in it on first run.

use std::{collections::HashMap, sync::Arc};

use anyhow::{Context, Result, anyhow};
use serde::Deserialize;
use serde_json::Value;
use uuid::Uuid;

use crate::{
    App,
    admin::{self, ImageInput, ProductInput, VariantInput},
    error::AppError,
    search,
};

#[derive(Deserialize)]
struct Seed {
    categories: Vec<Category>,
    products: Vec<Product>,
}

#[derive(Deserialize)]
struct Category {
    slug: String,
    name: String,
    department: String,
}

#[derive(Deserialize)]
struct Product {
    slug: String,
    sku: String,
    name: String,
    brand: String,
    category: String,
    description: String,
    attributes: Value,
    /// Name, hex, filter family. Empty when the product has no colour choice.
    #[serde(default)]
    colors: Vec<(String, String, String)>,
    sizes: Vec<Size>,
    #[serde(default)]
    expires_in_days: Option<i64>,
}

#[derive(Deserialize)]
struct Size {
    size: String,
    price: i32,
    #[serde(default)]
    was: Option<i32>,
    stock: i32,
}

pub async fn run(app: &Arc<App>) -> Result<()> {
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM products").fetch_one(&app.db).await?;
    if count > 0 {
        println!("The shop already has products, so nothing was added.");
        return Ok(());
    }
    let seed: Seed = serde_json::from_str(include_str!("../seed/products.json"))?;
    search::setup(app).await?;

    let mut categories: HashMap<String, Uuid> = HashMap::new();
    for (i, c) in seed.categories.iter().enumerate() {
        let id = sqlx::query_scalar(
            "INSERT INTO categories (slug, name, department, position) VALUES ($1, $2, $3, $4)
             ON CONFLICT (slug) DO UPDATE SET name = excluded.name RETURNING id",
        )
        .bind(&c.slug)
        .bind(&c.name)
        .bind(&c.department)
        .bind(i as i32)
        .fetch_one(&app.db)
        .await?;
        categories.insert(c.slug.clone(), id);
    }

    // Last in the file first, so the file's order is the "newest" order.
    for p in seed.products.iter().rev() {
        let colors = if p.colors.is_empty() {
            vec![Default::default()]
        } else {
            p.colors.clone()
        };
        let (mut images, mut variants) = (vec![], vec![]);
        for (c, (color, hex, family)) in colors.iter().enumerate() {
            let file = format!("{}-{c}.webp", p.slug);
            let body = std::fs::read(format!("seed/images/{file}"))
                .with_context(|| format!("seed/images/{file} is missing; run `npm run demo-images` in web"))?;
            let key = format!("demo/{file}");
            app.media.put(&key, body.into(), "image/webp").await?;
            let alt = if color.is_empty() { p.name.clone() } else { format!("{} in {color}", p.name) };
            images.push(ImageInput { key, alt, color: color.clone() });
            for (s, size) in p.sizes.iter().enumerate() {
                variants.push(VariantInput {
                    sku: format!("{}-{}{}", p.sku, c + 1, s + 1),
                    size: size.size.clone(),
                    color: color.clone(),
                    color_hex: hex.clone(),
                    color_family: family.clone(),
                    price: size.price,
                    compare_at_price: size.was,
                    // Vary stock a little so sold-out and low-stock states show up.
                    stock: (size.stock - 4 * c as i32).max(0),
                    batch_no: p.expires_in_days.map(|_| format!("B26-{}", p.sku)).unwrap_or_default(),
                    expires_on: p
                        .expires_in_days
                        .map(|d| (chrono::Utc::now() + chrono::Duration::days(d)).date_naive()),
                    ..Default::default()
                });
            }
        }
        let input = ProductInput {
            name: p.name.clone(),
            slug: p.slug.clone(),
            brand: p.brand.clone(),
            description: p.description.clone(),
            category_id: *categories.get(&p.category).context("unknown category in seed")?,
            status: "active".into(),
            attributes: p.attributes.clone(),
            variants,
            images,
        };
        admin::save(app, None, input).await.map_err(|e| match e {
            AppError::BadRequest(m) | AppError::Conflict(m) => anyhow!("{}: {m}", p.slug),
            AppError::Internal(e) => e,
            _ => anyhow!("{} could not be saved", p.slug),
        })?;
    }
    println!("Added {} products.", seed.products.len());
    Ok(())
}
