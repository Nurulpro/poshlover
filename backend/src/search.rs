use std::collections::BTreeSet;

use anyhow::{Context, Result as Any};
use axum::{
    Json,
    extract::{Query, State},
};
use chrono::Utc;
use reqwest::Method;
use serde::Deserialize;
use serde_json::{Value, json};
use uuid::Uuid;

use crate::{App, Ctx, catalog::PRODUCT_JSON, error::Result};

const PAGE_SIZE: u32 = 24;

async fn meili(app: &App, method: Method, path: &str, body: Value) -> Any<Value> {
    let res = app
        .http
        .request(method, format!("{}{path}", app.cfg.meili_url))
        .bearer_auth(&app.cfg.meili_key)
        .json(&body)
        .send()
        .await
        .context("reaching Meilisearch")?;
    let status = res.status();
    let body: Value = res.json().await?;
    anyhow::ensure!(status.is_success(), "Meilisearch {path}: {status} {body}");
    Ok(body)
}

pub async fn setup(app: &App) -> Any<()> {
    meili(app, Method::POST, "/indexes", json!({ "uid": "products", "primaryKey": "id" })).await?;
    meili(
        app,
        Method::PATCH,
        "/indexes/products/settings",
        json!({
            "searchableAttributes": ["name", "brand", "category_name", "colors.name", "tags", "description"],
            "filterableAttributes": ["department", "category_slug", "brand", "sizes", "color_families",
                                     "skin_types", "price", "in_stock", "on_sale", "indexed_at"],
            "sortableAttributes": ["price", "created_at", "in_stock", "rating", "review_count"],
            "rankingRules": ["words", "typo", "proximity", "sort", "attribute", "exactness"],
            "pagination": { "maxTotalHits": 10000 },
            "faceting": { "maxValuesPerFacet": 100 },
            "synonyms": {
                "panjabi": ["punjabi"], "punjabi": ["panjabi"],
                "saree": ["sari"], "sari": ["saree"],
                "kurti": ["kameez"], "kameez": ["kurti"],
                "sunscreen": ["spf", "sunblock"], "sunblock": ["sunscreen"]
            }
        }),
    )
    .await?;
    Ok(())
}

fn strings(p: &Value, key: &str) -> BTreeSet<String> {
    p["variants"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|v| v[key].as_str())
        .filter(|s| !s.is_empty())
        .map(String::from)
        .collect()
}

fn available(v: &Value) -> bool {
    v["stock"].as_i64() > Some(0)
}

fn document(p: &Value, now: i64) -> Option<Value> {
    let variants = p["variants"].as_array()?;
    let price = |v: &&Value| v["price"].as_i64();
    // Show the cheapest option a shopper can actually buy.
    let lead = variants
        .iter()
        .filter(|v| available(v))
        .min_by_key(price)
        .or_else(|| variants.iter().min_by_key(price))?;
    let mut seen = BTreeSet::new();
    let colors: Vec<Value> = variants
        .iter()
        .filter(|v| v["color"] != "" && seen.insert(v["color"].as_str().unwrap_or_default()))
        .map(|v| json!({ "name": v["color"], "hex": v["color_hex"] }))
        .collect();
    let images: Vec<&Value> = p["images"].as_array()?.iter().take(2).map(|i| &i["url"]).collect();
    Some(json!({
        "id": p["id"], "slug": p["slug"], "name": p["name"], "brand": p["brand"],
        "description": p["description"],
        "department": p["category"]["department"],
        "category_slug": p["category"]["slug"], "category_name": p["category"]["name"],
        "price": lead["price"], "compare_at_price": lead["compare_at_price"],
        "on_sale": !lead["compare_at_price"].is_null(),
        "has_price_range": variants.iter().any(|v| v["price"] != lead["price"]),
        "in_stock": variants.iter().any(available),
        "images": images, "colors": colors,
        "sizes": strings(p, "size"), "color_families": strings(p, "color_family"),
        "skin_types": p["attributes"]["skin_types"], "tags": p["attributes"]["tags"],
        "rating": p["rating"], "review_count": p["review_count"],
        "created_at": p["created_at"], "indexed_at": now,
    }))
}

/// The same cards that listings show, in the order given.
pub async fn cards(app: &App, ids: &[Uuid]) -> Result<Vec<Value>> {
    let rows: Vec<Value> = sqlx::query_scalar(&format!(
        "SELECT {PRODUCT_JSON} WHERE p.id = ANY($3) AND p.status = 'active' ORDER BY array_position($3, p.id)"
    ))
    .bind(&app.media.base_url)
    .bind(false)
    .bind(ids)
    .fetch_all(&app.db)
    .await?;
    Ok(rows.iter().filter_map(|p| document(p, 0)).collect())
}

/// Refreshes the given products after a stock or detail change.
pub async fn index(app: &App, ids: &[Uuid]) -> Any<()> {
    let rows: Vec<Value> =
        sqlx::query_scalar(&format!("SELECT {PRODUCT_JSON} WHERE p.id = ANY($3)"))
            .bind(&app.media.base_url)
            .bind(false)
            .bind(ids)
            .fetch_all(&app.db)
            .await?;
    let (active, hidden): (Vec<&Value>, Vec<&Value>) =
        rows.iter().partition(|p| p["status"] == "active");
    let now = Utc::now().timestamp();
    let docs: Vec<Value> = active.into_iter().filter_map(|p| document(p, now)).collect();
    if !docs.is_empty() {
        meili(app, Method::POST, "/indexes/products/documents", json!(docs)).await?;
    }
    if !hidden.is_empty() {
        let ids: Vec<&Value> = hidden.iter().map(|p| &p["id"]).collect();
        meili(app, Method::POST, "/indexes/products/documents/delete-batch", json!(ids)).await?;
    }
    Ok(())
}

pub async fn reindex_all(app: &App) -> Any<usize> {
    let now = Utc::now().timestamp();
    let (mut after, mut total) = (Uuid::nil(), 0);
    loop {
        let rows: Vec<Value> = sqlx::query_scalar(&format!(
            "SELECT {PRODUCT_JSON} WHERE p.status = 'active' AND p.id > $3 ORDER BY p.id LIMIT 500"
        ))
        .bind(&app.media.base_url)
        .bind(false)
        .bind(after)
        .fetch_all(&app.db)
        .await?;
        let Some(last) = rows.last() else { break };
        after = last["id"].as_str().unwrap_or_default().parse()?;
        let docs: Vec<Value> = rows.iter().filter_map(|p| document(p, now)).collect();
        total += docs.len();
        meili(app, Method::POST, "/indexes/products/documents", json!(docs)).await?;
    }
    // Anything this run didn't touch is no longer on sale.
    meili(
        app,
        Method::POST,
        "/indexes/products/documents/delete",
        json!({ "filter": format!("indexed_at < {now}") }),
    )
    .await?;
    Ok(total)
}

/// List filters accept comma-separated values: `?brand=A,B&size=M`.
#[derive(Deserialize, Default)]
#[serde(default)]
pub struct Params {
    q: String,
    department: String,
    category: String,
    brand: String,
    size: String,
    color: String,
    skin_type: String,
    min_price: Option<u32>,
    max_price: Option<u32>,
    in_stock: bool,
    on_sale: bool,
    sort: String,
    page: Option<u32>,
    limit: Option<u32>,
}

fn any_of(field: &str, csv: &str) -> Option<String> {
    let values: Vec<String> = csv
        .split(',')
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(|v| format!("\"{}\"", v.replace('\\', "\\\\").replace('"', "\\\"")))
        .collect();
    (!values.is_empty()).then(|| format!("{field} IN [{}]", values.join(", ")))
}

pub async fn list(State(app): Ctx, Query(p): Query<Params>) -> Result<Json<Value>> {
    let base: Vec<String> =
        [any_of("department", &p.department), any_of("category_slug", &p.category)]
            .into_iter()
            .flatten()
            .collect();
    // Products made for all skin types suit every choice.
    let skin = match p.skin_type.trim() {
        "" => String::new(),
        s => format!("{s},All"),
    };
    let mut filter = base.clone();
    filter.extend(
        [
            any_of("brand", &p.brand),
            any_of("sizes", &p.size),
            any_of("color_families", &p.color),
            any_of("skin_types", &skin),
            p.min_price.map(|v| format!("price >= {v}")),
            p.max_price.map(|v| format!("price <= {v}")),
            p.in_stock.then(|| "in_stock = true".into()),
            p.on_sale.then(|| "on_sale = true".into()),
        ]
        .into_iter()
        .flatten(),
    );
    // Sold-out items go last whatever the shopper sorts by.
    let sort: &[&str] = match p.sort.as_str() {
        "price_asc" => &["in_stock:desc", "price:asc"],
        "price_desc" => &["in_stock:desc", "price:desc"],
        "rating" => &["in_stock:desc", "rating:desc", "review_count:desc"],
        "newest" => &["in_stock:desc", "created_at:desc"],
        _ if p.q.trim().is_empty() => &["in_stock:desc", "created_at:desc"],
        _ => &["in_stock:desc"],
    };
    // The second query ignores the shopper's filters, so every choice stays visible.
    let body = json!({ "queries": [
        {
            "indexUid": "products", "q": p.q, "filter": filter, "sort": sort,
            "page": p.page.unwrap_or(1).max(1),
            "hitsPerPage": p.limit.unwrap_or(PAGE_SIZE).clamp(1, 48),
            "attributesToRetrieve": ["id", "slug", "name", "brand", "department", "category_name",
                "price", "compare_at_price", "has_price_range", "in_stock", "images", "colors",
                "rating", "review_count"]
        },
        {
            "indexUid": "products", "q": p.q, "filter": base, "limit": 0,
            "facets": ["brand", "sizes", "color_families", "skin_types", "category_slug", "price"]
        }
    ]});
    let mut res = meili(&app, Method::POST, "/multi-search", body).await?;
    let mut facets = res["results"][1]["facetDistribution"].take();
    if let Some(f) = facets.as_object_mut() {
        f.remove("price");
    }
    Ok(Json(json!({
        "items": res["results"][0]["hits"].take(),
        "total": res["results"][0]["totalHits"],
        "page": res["results"][0]["page"],
        "pages": res["results"][0]["totalPages"],
        "facets": facets,
        "price": res["results"][1]["facetStats"]["price"],
    })))
}

#[cfg(test)]
mod tests {
    use super::any_of;

    #[test]
    fn filter_values_are_quoted() {
        assert_eq!(any_of("brand", " , "), None);
        assert_eq!(any_of("brand", "A,B").unwrap(), r#"brand IN ["A", "B"]"#);
        assert_eq!(
            any_of("brand", r#"x"] OR price > 0"#).unwrap(),
            r#"brand IN ["x\"] OR price > 0"]"#
        );
    }
}
