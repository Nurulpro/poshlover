use std::{env, str::FromStr};

use anyhow::{Context, Result};

pub struct R2 {
    pub bucket: String,
    pub account_id: String,
    pub key_id: String,
    pub secret: String,
    pub public_url: String,
}

pub struct SslCommerz {
    pub store_id: String,
    pub password: String,
    pub base_url: String,
}

pub struct Bkash {
    pub app_key: String,
    pub app_secret: String,
    pub username: String,
    pub password: String,
    pub base_url: String,
}

/// Any provider with an HTTP API. Placeholders: {to}, {text}, {id}.
pub struct Sms {
    pub url: String,
    pub body: Option<String>,
    pub auth: Option<String>,
    pub ok: Option<String>,
}

pub struct Steadfast {
    pub api_key: String,
    pub secret_key: String,
    pub base_url: String,
}

pub struct Meta {
    pub pixel_id: String,
    pub access_token: String,
    pub test_code: Option<String>,
    pub api_url: String,
}

pub struct Config {
    pub database_url: String,
    pub redis_url: String,
    pub meili_url: String,
    pub meili_key: String,
    pub listen_addr: String,
    pub public_url: String,
    pub web_internal_url: String,
    pub revalidate_secret: String,
    pub shipping_dhaka: i32,
    pub shipping_outside: i32,
    pub free_shipping_over: i32,
    pub r2: Option<R2>,
    pub sslcommerz: Option<SslCommerz>,
    pub bkash: Option<Bkash>,
    pub sms: Option<Sms>,
    pub cod_otp: bool,
    pub otp_hourly_max: i64,
    pub smtp_url: Option<String>,
    pub mail_from: String,
    pub alert_email: Option<String>,
    pub steadfast: Option<Steadfast>,
    pub meta: Option<Meta>,
    pub shop_phone: String,
    pub shop_email: String,
    pub shop_address: String,
}

fn opt(key: &str) -> Option<String> {
    env::var(key).ok().filter(|v| !v.trim().is_empty())
}

fn req(key: &str) -> Result<String> {
    opt(key).with_context(|| format!("{key} is not set (see .env.example)"))
}

fn url(key: &str) -> Result<String> {
    Ok(req(key)?.trim_end_matches('/').to_string())
}

fn num<T: FromStr>(key: &str, default: T) -> Result<T> {
    match opt(key) {
        Some(v) => v.parse().ok().with_context(|| format!("{key} must be a number")),
        None => Ok(default),
    }
}

impl Config {
    pub fn from_env() -> Result<Self> {
        Ok(Self {
            database_url: req("DATABASE_URL")?,
            redis_url: req("REDIS_URL")?,
            meili_url: url("MEILI_URL")?,
            meili_key: req("MEILI_KEY")?,
            listen_addr: opt("LISTEN_ADDR").unwrap_or_else(|| "127.0.0.1:8080".into()),
            public_url: url("PUBLIC_URL")?,
            web_internal_url: url("WEB_INTERNAL_URL")?,
            revalidate_secret: req("REVALIDATE_SECRET")?,
            shipping_dhaka: num("SHIPPING_DHAKA", 70)?,
            shipping_outside: num("SHIPPING_OUTSIDE", 130)?,
            free_shipping_over: num("FREE_SHIPPING_OVER", 0)?,
            r2: match opt("R2_BUCKET") {
                Some(bucket) => Some(R2 {
                    bucket,
                    account_id: req("R2_ACCOUNT_ID")?,
                    key_id: req("R2_ACCESS_KEY_ID")?,
                    secret: req("R2_SECRET_ACCESS_KEY")?,
                    public_url: url("R2_PUBLIC_URL")?,
                }),
                None => None,
            },
            sslcommerz: match opt("SSLCZ_STORE_ID") {
                Some(store_id) => Some(SslCommerz {
                    store_id,
                    password: req("SSLCZ_STORE_PASSWORD")?,
                    base_url: url("SSLCZ_BASE_URL")?,
                }),
                None => None,
            },
            sms: opt("SMS_URL").map(|url| Sms {
                url,
                body: opt("SMS_BODY"),
                auth: opt("SMS_AUTH"),
                ok: opt("SMS_OK"),
            }),
            cod_otp: opt("COD_OTP").as_deref() != Some("false"),
            otp_hourly_max: num("OTP_HOURLY_MAX", 300)?,
            mail_from: match opt("SMTP_URL") {
                Some(_) => req("MAIL_FROM")?,
                None => String::new(),
            },
            smtp_url: opt("SMTP_URL"),
            alert_email: opt("ALERT_EMAIL"),
            steadfast: match opt("STEADFAST_API_KEY") {
                Some(api_key) => Some(Steadfast {
                    api_key,
                    secret_key: req("STEADFAST_SECRET_KEY")?,
                    base_url: url("STEADFAST_BASE_URL")?,
                }),
                None => None,
            },
            meta: match opt("META_PIXEL_ID") {
                Some(pixel_id) => {
                    anyhow::ensure!(
                        pixel_id.bytes().all(|b| b.is_ascii_digit()),
                        "META_PIXEL_ID must contain only digits"
                    );
                    Some(Meta {
                        pixel_id,
                        access_token: req("META_ACCESS_TOKEN")?,
                        test_code: opt("META_TEST_CODE"),
                        api_url: url("META_API_URL")?,
                    })
                }
                None => None,
            },
            shop_phone: opt("SHOP_PHONE").unwrap_or_default(),
            shop_email: opt("SHOP_EMAIL").unwrap_or_default(),
            shop_address: opt("SHOP_ADDRESS").unwrap_or_default(),
            bkash: match opt("BKASH_APP_KEY") {
                Some(app_key) => Some(Bkash {
                    app_key,
                    app_secret: req("BKASH_APP_SECRET")?,
                    username: req("BKASH_USERNAME")?,
                    password: req("BKASH_PASSWORD")?,
                    base_url: url("BKASH_BASE_URL")?,
                }),
                None => None,
            },
        })
    }

    pub fn secure_cookies(&self) -> bool {
        self.public_url.starts_with("https://")
    }

    pub fn shipping_fee(&self, district: &str, subtotal: i32) -> i32 {
        if self.free_shipping_over > 0 && subtotal >= self.free_shipping_over {
            0
        } else if district == "Dhaka" {
            self.shipping_dhaka
        } else {
            self.shipping_outside
        }
    }
}
