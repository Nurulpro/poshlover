# Poshlover

Online shop for fashion and beauty. Next.js storefront and admin, Rust (Axum) API,
PostgreSQL, Meilisearch, Valkey, and Cloudflare R2 for images.

## Run it locally

You need Docker Desktop, Rust and Node.js 20 or newer.

```sh
# First time only
cp backend/.env.example backend/.env        # set REVALIDATE_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD
cp web/.env.example web/.env.local          # use the same REVALIDATE_SECRET
docker compose up -d
cd web && npm install && npm run demo-images
cd ../backend && cargo run -- seed && cargo run -- create-admin

# Every time, in separate terminals
docker compose up -d
cd backend && cargo run
cd web && npm run dev
```

Shop: http://localhost:3000. Admin: http://localhost:3000/admin.

`npm run build` reads products from the API, so the API must be running.

## API commands

| Command | What it does |
| --- | --- |
| `cargo run` | Starts the API |
| `cargo run -- seed` | Adds demo products, only if the shop is empty |
| `cargo run -- create-admin` | Creates the admin in `.env`, or resets its password |
| `cargo run -- reindex` | Rebuilds the search index |
| `cargo test` | Runs unit tests |

## Going live

Fill these in `backend/.env`, then restart the API. Each feature stays off until its keys are set.

| Setting | Turns on |
| --- | --- |
| `SHOP_PHONE`, `SHOP_EMAIL`, `SHOP_ADDRESS` | Contact details on the contact page, policies and invoices |
| `SMS_URL`, `SMS_OK` | Order texts, and the code that cash-on-delivery buyers enter |
| `SMTP_URL`, `MAIL_FROM` | Order emails and password reset |
| `ALERT_EMAIL` | Error alerts, at most one every 10 minutes. Needs email. |
| `META_PIXEL_ID`, `META_ACCESS_TOKEN` | Facebook and Instagram ad tracking. The privacy page updates itself. |
| `STEADFAST_API_KEY`, `STEADFAST_SECRET_KEY` | The "Book with Steadfast" button |

To try texts and emails without a provider, set `SMS_URL=log` and `SMTP_URL=log`. They appear in the API's terminal.

An alert can't be sent if the API itself is down, so also point an uptime monitor at `/api/health`.

## Backups

`docker compose up -d` also runs a daily backup into `backups/`, kept for 14 days. The files hold customer
data, and they sit on the same disk as the database, so copy them somewhere else that is private.
Product photos in `backend/media` are not included.

To restore, stop the API first. This replaces everything in the database:

```sh
docker compose exec postgres dropdb -U poshlover --force poshlover
docker compose exec postgres createdb -U poshlover poshlover
docker compose exec backup pg_restore -d poshlover --no-owner /backups/FILE.dump
```

## Good to know

- Booking with Steadfast marks the order shipped. Its status is checked every 10 minutes, and a delivered parcel marks the order delivered and paid.
- A delivered order can be reviewed from its order page. Reviews appear once you approve them under Reviews.
- Cancelling an order gives its coupon use back.
- Purchases are reported to Meta by the API, not by the browser, about a minute after an order is confirmed. To test, set `META_TEST_CODE` and watch "Test events" in Events Manager.
- Parcels that come back are listed under "Courier problem". Cancel the order once you have the parcel, and its stock returns.
- Prices are whole taka.
- PostgreSQL is the source of truth. Meilisearch is a copy, rebuilt every 30 minutes.
- Online orders hold stock for 30 minutes. Before releasing it, the API asks the gateway whether the order was paid.
- A payment counts only after the API confirms it with bKash or SSLCommerz. The customer's return link proves nothing.
- bKash and SSLCommerz appear at checkout once their keys are in `backend/.env`.
- Images go to `backend/media` until `R2_BUCKET` is set. Then also set `MEDIA_HOST` in `web/.env.local`.
- Refunds are sent from the gateway's merchant panel, then marked in the admin.
