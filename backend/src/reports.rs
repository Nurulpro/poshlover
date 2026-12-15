use axum::{
    Json,
    extract::{Query, State},
    http::header,
    response::IntoResponse,
};
use chrono::{Days, NaiveDate};
use serde::Deserialize;
use serde_json::Value;

use crate::{
    Ctx,
    error::{Result, bad},
};

#[derive(Deserialize)]
pub struct Range {
    from: NaiveDate,
    to: NaiveDate,
}

impl Range {
    fn check(&self) -> Result<()> {
        if self.to < self.from || (self.to - self.from).num_days() > 366 {
            return bad("Choose a period of up to one year.");
        }
        Ok(())
    }
}

/// Orders in the period $1 to $2, counted by the day they were placed in Dhaka.
const IN_PERIOD: &str = "created_at >= $1::timestamp AT TIME ZONE 'Asia/Dhaka'
    AND created_at < ($2 + 1)::timestamp AT TIME ZONE 'Asia/Dhaka'";
const SOLD: &str = "status NOT IN ('pending_payment', 'cancelled')";

pub async fn summary(State(app): Ctx, Query(r): Query<Range>) -> Result<Json<Value>> {
    r.check()?;
    let list = |name: &str, label: &str| {
        format!(
            "'{name}', (SELECT coalesce(jsonb_agg(x ORDER BY x.sales DESC), '[]') FROM (
                SELECT {label} AS label, count(*) AS count, sum(total) AS sales FROM o
                WHERE {label} IS NOT NULL GROUP BY 1 ORDER BY 3 DESC LIMIT 10) x)"
        )
    };
    let mut report: Value = sqlx::query_scalar(&format!(
        "WITH o AS (SELECT *, (created_at AT TIME ZONE 'Asia/Dhaka')::date AS day FROM orders
                    WHERE {IN_PERIOD} AND {SOLD}),
              i AS (SELECT i.name, i.qty, i.qty * i.price AS amount, c.name AS category
                    FROM order_items i JOIN o ON o.id = i.order_id
                    LEFT JOIN variants v ON v.id = i.variant_id
                    LEFT JOIN products p ON p.id = v.product_id LEFT JOIN categories c ON c.id = p.category_id)
         SELECT jsonb_build_object(
            'orders', (SELECT count(*) FROM o), 'sales', (SELECT coalesce(sum(total), 0) FROM o),
            'items', (SELECT coalesce(sum(qty), 0) FROM i),
            'discount', (SELECT coalesce(sum(discount), 0) FROM o),
            'delivery', (SELECT coalesce(sum(shipping), 0) FROM o),
            'cancelled', (SELECT count(*) FROM orders WHERE {IN_PERIOD} AND status = 'cancelled'
                AND (payment_method = 'cod' OR payment_status <> 'unpaid')),
            'days', (SELECT jsonb_agg(x ORDER BY x.day) FROM (
                SELECT d::date AS day, count(o.id) AS orders, coalesce(sum(o.total), 0) AS sales
                FROM generate_series($1::timestamp, $2::timestamp, '1 day') d LEFT JOIN o ON o.day = d::date
                GROUP BY 1) x),
            'products', (SELECT coalesce(jsonb_agg(x ORDER BY x.sales DESC), '[]') FROM (
                SELECT name AS label, sum(qty) AS count, sum(amount) AS sales FROM i GROUP BY 1 ORDER BY 3 DESC LIMIT 10) x),
            'categories', (SELECT coalesce(jsonb_agg(x ORDER BY x.sales DESC), '[]') FROM (
                SELECT coalesce(category, 'Deleted products') AS label, sum(qty) AS count, sum(amount) AS sales
                FROM i GROUP BY 1) x),
            {}, {}, {})",
        list("districts", "district"),
        list("methods", "payment_method"),
        list("coupons", "coupon_code"),
    ))
    .bind(r.from)
    .bind(r.to)
    .fetch_one(&app.db)
    .await?;
    // The same number of days just before, for comparison.
    let length = Days::new((r.to - r.from).num_days() as u64 + 1);
    let before: Option<Value> = match (r.from.checked_sub_days(length), r.to.checked_sub_days(length)) {
        (Some(from), Some(to)) => {
            sqlx::query_scalar(&format!(
                "SELECT jsonb_build_object('orders', count(*), 'sales', coalesce(sum(total), 0))
                 FROM orders WHERE {IN_PERIOD} AND {SOLD}"
            ))
            .bind(from)
            .bind(to)
            .fetch_optional(&app.db)
            .await?
        }
        _ => None,
    };
    report["previous"] = before.into();
    Ok(Json(report))
}

/// Quotes a value, and stops customer text from running as a spreadsheet formula.
fn cell(s: &str) -> String {
    let guard = if s.starts_with(['=', '+', '-', '@', '\t', '\r']) { "'" } else { "" };
    format!("\"{guard}{}\"", s.replace('"', "\"\""))
}

pub async fn export(State(app): Ctx, Query(r): Query<Range>) -> Result<impl IntoResponse> {
    r.check()?;
    let rows: Vec<Vec<String>> = sqlx::query_scalar(&format!(
        "SELECT ARRAY[number, to_char(created_at AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD HH24:MI'), status,
            payment_method, payment_status, name,
            left(phone, 5) || '-' || substr(phone, 6), email, address, area, district,
            (SELECT string_agg(qty || ' x ' || i.name || ' (' || concat_ws(', ', nullif(color, ''), nullif(size, '')) || ')', '; ')
             FROM order_items i WHERE i.order_id = orders.id),
            subtotal::text, discount::text, coalesce(coupon_code, ''), shipping::text, total::text,
            coalesce(courier_id, '')]
         FROM orders WHERE {IN_PERIOD} AND status <> 'pending_payment' ORDER BY created_at"
    ))
    .bind(r.from)
    .bind(r.to)
    .fetch_all(&app.db)
    .await?;
    // The mark at the start makes Excel read Bangla names correctly.
    let mut csv = String::from(
        "\u{feff}Order,Date,Status,Payment method,Payment status,Name,Phone,Email,Address,Area,District,Items,\
         Subtotal,Discount,Coupon,Delivery,Total,Consignment\r\n",
    );
    for row in rows {
        csv += &row.iter().map(|c| cell(c)).collect::<Vec<_>>().join(",");
        csv += "\r\n";
    }
    let name = format!("attachment; filename=\"poshlover-orders-{}-to-{}.csv\"", r.from, r.to);
    Ok(([(header::CONTENT_TYPE, "text/csv; charset=utf-8".to_string()), (header::CONTENT_DISPOSITION, name)], csv))
}

#[cfg(test)]
mod tests {
    use super::cell;

    #[test]
    fn cells_are_safe() {
        assert_eq!(cell("a \"b\", c"), "\"a \"\"b\"\", c\"");
        assert_eq!(cell("=HYPERLINK(1)"), "\"'=HYPERLINK(1)\"");
    }
}
