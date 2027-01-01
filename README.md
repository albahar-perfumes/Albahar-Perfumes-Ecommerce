# AlBahar Perfumes — E-Commerce Platform

A full-stack, bilingual (Arabic/English) e-commerce store built for [AlBahar Perfumes](https://albaharperfumes.com), a Kuwait-based luxury oud and perfume retailer. A custom-built platform with full ownership, no subscription fees, and deep integration with Kuwait-local payment and delivery services.

---

## Live Site

**Production:** https://albaharperfumes.com  
**Repository:** https://github.com/Killerbee663/Albahar-Perfumes-Ecommerce

---

## Tech Stack

| Layer            | Technology                                                     |
| ---------------- | -------------------------------------------------------------- |
| Frontend         | React 19, TypeScript, Vite, TailwindCSS, LinguiJS (AR/EN i18n) |
| Backend          | Node.js, Express, TypeScript                                   |
| Database         | SQLite via better-sqlite3                                      |
| Search           | Elasticsearch 8 (product search + suggestions, graceful fallback) + SQLite FTS5 |
| Email            | Resend (password resets and invoice links)                     |
| Payments         | uPayments (KNET, Visa, Mastercard, Apple Pay, Google Pay)      |
| Delivery         | Armada Delivery API v2 in Kuwait, Pack N Move Shipments API abroad |
| Notifications    | WhatsApp via Kapso (WhatsApp Cloud API), retries               |
| Analytics        | GA4 with web-vitals, Google Ads, Clarity, Meta and TikTok Pixel, loaded after cookie consent |
| Geocoding        | OpenStreetMap Nominatim (address autocomplete, proxied + cached) |
| CDN / Security   | Cloudflare (proxy, DDoS, SSL)                                  |
| Error Tracking   | Sentry (client + server)                                       |
| Containerisation | Docker + Docker Compose                                        |
| Hosting          | Contabo VPS, Ubuntu 24.04, Nginx reverse proxy                 |
| Backups          | SQLite snapshots, PDFs and uploaded images to Backblaze B2 via rclone in `scripts/backup-db.sh` |

---

## Features

- Bilingual storefront — full Arabic (RTL) and English (LTR) support with instant toggle
- Product catalog with categories, filters, FTS5 search in both languages
- Size variants for perfume oils (15/30/60/120/200 ml) with an automatic price ladder and per-size stock ledger
- Shopping cart with coupon/discount code support
- Customers can pay online through uPayments or choose cash on delivery for eligible Kuwait orders.
- Order management with real-time delivery dispatch via Armada (3 Kuwait branches) and live per-order fee estimates
- International orders to Saudi Arabia, the UAE, Qatar, Bahrain and Oman with Pack N Move. Every country is closed until staff open it.
- Customer accounts — order history, saved addresses
- Product reviews and ratings
- Admin for phones and desktop with today's sales, orders, stock per size, customers, offers and shop content
- Staff can enter wholesale orders and record payment separately.
- Blog with public listing and per-post pages (slug-based) plus full admin CRUD
- Instagram feed integration (admin-managed, locally cached thumbnails)
- Kuwait address autocomplete at checkout via OpenStreetMap Nominatim (server-side proxy, cached)
- Owners receive WhatsApp alerts for confirmed orders and driver assignments.
- Contact Us page and Complaints page routing to WhatsApp
- NDA request form
- Sentry error monitoring on both client and server (with in-app-browser noise filters)

---

## Project Structure

```
/
├── client/                  # React + Vite frontend
│   ├── src/
│   │   ├── components/      # Shared UI components
│   │   ├── contexts/        # React contexts (Auth, Cart, Locale, Theme)
│   │   ├── i18n/            # LinguiJS translation catalogs (ar/, en/)
│   │   ├── lib/             # API client, types, utilities
│   │   └── pages/           # Page components + admin pages
│   └── vite.config.ts
├── server/                  # Express backend
│   ├── db/                  # SQLite schema, migrations, seed, variant policy
│   ├── lib/                 # Shared libs (Armada, WhatsApp, order logic)
│   ├── middleware/          # Auth middleware
│   ├── routes/              # API route handlers (incl. payments/, admin/)
│   ├── src/                 # Entry point (instrument.ts, index.ts) + tests/
│   └── public/              # Served images
├── data/                    # SQLite database, uploaded images and product PDFs. Git ignores this Docker bind mount.
├── scripts/                 # Ops scripts (backup-db.sh: SQLite, PDFs and uploaded images → Backblaze B2)
├── .github/workflows/       # CI (typecheck, tests, client build)
├── docker-compose.yml
├── Dockerfile
└── .env                     # Environment variables (gitignored)
```

---

## Prerequisites

- **Node.js** `>=20.19.0` (production Docker image uses `node:22-alpine`)
- **npm** `10.x` (ships with Node 22)
- **Docker** + **Docker Compose** (for production deployment)
- The server needs FFmpeg with the `libx264` encoder for homepage video uploads and their tests. The container installs it. For local runs, put `ffmpeg` on `PATH` or set `FFMPEG_PATH` to the executable.

---

## Local Development Setup

**1. Clone the repository**

```bash
git clone https://github.com/Killerbee663/Albahar-Perfumes-Ecommerce.git
cd Albahar-Perfumes-Ecommerce
```

**2. Install dependencies**

```bash
npm install
npm install --prefix client
npm install --prefix server
```

**3. Configure environment variables**

```bash
cp .env.example .env
# Edit .env with your values — see Environment Variables section below
```

**4. Start development servers**

```bash
npm run dev
```

This starts both servers concurrently:

- Backend API: `http://localhost:3001`
- Frontend: `http://localhost:5173`

The database is created automatically on first run at `data/store.db`. Migrations and seed data run automatically on server startup.

---

## Available Scripts

### Root

| Script                 | Description                                                        |
| ---------------------- | ------------------------------------------------------------------ |
| `npm run dev`          | Start both client and server in development mode                   |
| `npm run start`        | Start compiled production server                                   |
| `npm run build`        | Compile i18n catalogs, build client and server for production      |
| `npm run typecheck`    | Run TypeScript checks on both client and server                    |
| `npm run test`         | Run full test suite (client + server)                              |
| `npm run lint`         | Lint both client and server                                        |
| `npm run i18n:extract` | Extract translation strings from source                            |
| `npm run i18n:compile` | Compile translation catalogs                                       |

### Client (`cd client`)

| Script                 | Description                            |
| ---------------------- | -------------------------------------- |
| `npm run dev`          | Start Vite dev server on port 5173     |
| `npm run build`        | Production build to `client/dist/`     |
| `npm run preview`      | Preview production build locally       |
| `npm run typecheck`    | Check the client TypeScript projects with `tsc -b` |
| `npm run test`         | Run Vitest test suite                  |
| `npm run test:watch`   | Run Vitest in watch mode               |
| `npm run i18n:extract` | Extract `t()` strings to `.po` files   |
| `npm run i18n:compile` | Compile `.po` files to `.mjs` catalogs |

### Server (`cd server`)

| Script               | Description                                |
| -------------------- | ------------------------------------------ |
| `npm run dev`        | Start server with `tsx watch` (hot reload) |
| `npm run build`      | Compile TypeScript to `dist/`              |
| `npm run start`      | Start compiled production server           |
| `npm run typecheck`  | TypeScript check                           |
| `npm run test`       | Run `node:test` suite                      |
| `npm run test:watch` | Run tests in watch mode                    |

---

## Environment Variables

Copy `.env.example` to `.env` and fill in all values before running.

`.env.example` covers the core auth, payment, delivery and WhatsApp keys only. The observability and analytics keys below (`SENTRY_DSN`, `VITE_SENTRY_DSN`, `SENTRY_AUTH_TOKEN`, `RESEND_API_KEY`, `ELASTICSEARCH_URL`, `VITE_GA4_ID`, `VITE_GOOGLE_ADS_ID`, `VITE_CLARITY_ID`, `VITE_META_PIXEL_ID`, `VITE_TIKTOK_PIXEL_ID`) are not in the template — add them by hand. Everything with a documented default is optional.

Docker excludes `.env` from the image. Set runtime variables under `services.app.environment` and build arguments under `build.args` in `docker-compose.yml`. The container uses `/app/data/store.db`. Docker builds use `SENTRY_DSN` for the client's Sentry DSN.

| Variable                    | Description                                                                                 |
| --------------------------- | ------------------------------------------------------------------------------------------- |
| `TOKEN_SECRET`              | JWT signing secret — generate with `openssl rand -hex 32`. Required in production.          |
| `ADMIN_EMAIL`               | Owner email. On upgrade this must match an existing admin's email exactly.                   |
| `ADMIN_PASSWORD`            | Sets the initial password for a new owner. The owner can change it on the Staff page.       |
| `ALLOWED_ORIGIN`            | CORS allowed origin (`http://localhost:5173` in dev, `https://albaharperfumes.com` in prod) |
| `SERVER_URL`                | Public server URL used for payment callback URLs                                            |
| `DELIVERY_FEE`              | Initial fallback fee in KWD if `VITE_DELIVERY_FEE` is unset. Edit it in Store settings after setup. |
| `VITE_DELIVERY_FEE`         | Initial fallback fee in KWD. The server reads it once when it creates Store settings. |
| `ARMADA_ESTIMATE_BUFFER_FILS` | Safety buffer (fils) added to area-centroid fee estimates; default 250                    |
| `VITE_WHATSAPP_NUMBER`      | Initial public WhatsApp number with country code. The server reads it once when it creates Store settings. |
| `KAPSO_API_KEY`             | Kapso project API key — see setup instructions below                                        |
| `KAPSO_PHONE_NUMBER_ID`     | Kapso ID of the connected business number that sends the notifications                      |
| `WHATSAPP_NOTIFY_NUMBER`    | Store owner's number that receives the notifications (not the business number itself)       |
| `KAPSO_TEMPLATE_NAME`       | Optional — approved Arabic utility template used when the owner's 24-hour window is closed   |
| `KAPSO_ORDER_TEMPLATE_NAME` | Optional — six-variable utility template for new-order alerts (order, total, customer, products, address, delivery) |
| `UPAYMENTS_API_KEY`         | uPayments API key from merchant dashboard                                                   |
| `UPAYMENTS_SECRET`          | uPayments API Secret Key; HMAC-signs API requests (mandatory from 2027-01-01)                |
| `UPAYMENTS_ENVIRONMENT`     | `production` for live, `sandbox` for testing                                                |
| `ARMADA_API_KEY`            | Armada delivery API key (starts with `main_`)                                               |
| `ARMADA_API_SECRET`         | Armada delivery API secret (UUID format)                                                    |
| `ARMADA_WEBHOOK_URL`        | Reference only — the callback URL you paste into the Armada dashboard. Not read by the app. |
| `ARMADA_WEBHOOK_SECRET`     | Optional. If set, the sender must supply the same value in `x-armada-webhook-secret`. The server checks delivery and wallet data with signed Armada requests either way. |
| `ARMADA_DEFAULT_BRANCH`     | Branch for fee estimates. Staff choose the pickup branch when packing. |
| `ARMADA_BRANCH_FAHAD`       | Armada branch ID for Fahad Al Ahmad location                                                |
| `ARMADA_BRANCH_QURAIN`      | Armada branch ID for Qurain location                                                        |
| `ARMADA_BRANCH_BNEID`       | Armada branch ID for Bneid Al Qar location                                                  |
| `PNM_API_URL`               | Pack N Move API address. The demo is `https://dev.pnm-ics.com/api`. International shipping stays off without it. |
| `PNM_API_KEY`               | Pack N Move API key. The server sends it in `Authorization` without `Bearer`. International shipping stays off without it. |
| `PNM_SHIPPER_ID`            | Address book ID of the store in Pack N Move. Leave it empty only if the account uses the "Use PNM KW Address" setting. |
| `SENTRY_DSN`                | Sentry DSN for server error tracking                                                        |
| `VITE_SENTRY_DSN`           | Sentry DSN for client error tracking (dev only; Docker builds use `SENTRY_DSN`)             |
| `SENTRY_AUTH_TOKEN`         | Optional — Sentry auth token for uploading sourcemaps at build time                         |
| `ELASTICSEARCH_URL`         | Elasticsearch endpoint — set automatically by docker-compose in production (`http://elasticsearch:9200`); leave unset in dev to use FTS5 only |
| `RESEND_API_KEY`            | Resend API key for password resets and invoice links. Email is disabled if unset.           |
| `VITE_GA4_ID`               | Google Analytics 4 measurement ID, also used for page speed reports. Build-time; loads after cookie consent. |
| `VITE_GOOGLE_ADS_ID`        | Google Ads tag ID (`AW-...`). Build-time; loads after cookie consent.                        |
| `VITE_CLARITY_ID`           | Microsoft Clarity project ID. Build-time; loads after cookie consent.                        |
| `VITE_META_PIXEL_ID`        | Meta (Facebook) Pixel ID. Build-time; loads after cookie consent.                            |
| `VITE_TIKTOK_PIXEL_ID`      | TikTok Pixel ID. Build-time; loads after cookie consent.                                     |
| `VITE_SITE_URL`             | Canonical site URL for SEO tags; default `https://albaharperfumes.com`                      |
| `VITE_API_BASE`             | API base path for the client; default `/api`                                                |
| `PORT`                      | Server listen port; default `3001`                                                          |
| `DATABASE_PATH`             | Override the SQLite file location; default `data/store.db`                                  |
| `BCRYPT_ROUNDS`             | Password hashing cost; default `10`                                                         |
| `UPLOAD_DIR`                | Admin image upload directory; default `data/imgs`                                           |
| `UPLOAD_MAX_FILE_SIZE`      | Max upload size in bytes; default `5242880` (5 MB)                                           |
| `UPLOAD_MAX_FILE_COUNT`     | Max files per upload request; default `10`                                                  |
| `DOCUMENTS_DIR`             | Stores PDFs for Product documents and Library books. Defaults to `data/documents`.          |

---

## Database

SQLite database stored at `data/store.db` (gitignored).

**Migrations** run automatically on every server startup — no CLI command needed. The `_migrations` table tracks applied migrations and ensures idempotency.

**Seed data** runs automatically on first startup when the database is empty. It creates the admin user and populates initial product catalog.

### Backups

Cron runs `scripts/backup-db.sh` on the VPS every 6 hours. The script also runs before each deploy. It uses the rclone remote `b2` for the Backblaze B2 bucket `albahar-perfumes-backups`.

1. The script saves a snapshot of `store.db` in `/home/deploy/backups`. It stops with an error if the database or `orders` table is missing.
2. It copies PDFs for Product documents and Library books from `data/documents` to `documents/` in B2.
3. It copies snapshots to B2 even if a PDF upload failed.
4. It checks B2 for each PDF the snapshot lists. It logs the name of each missing or wrong-sized PDF.
5. It deletes snapshots older than 7 days on the server and older than 30 days in B2. If the snapshot upload fails, it deletes nothing.
6. It copies uploaded images to B2. A failed image upload does not affect the database backup.

| Images | Folder on the server | Folder in B2 |
| --- | --- | --- |
| Product images and book covers | `data/imgs` | `imgs/` |
| Instagram images | `data/instagram` | `instagram/<time saved, in UTC>/` |

The app can reuse an Instagram image's filename, so the script saves each version it backs up in a folder named after the time the app saved it. The script skips catalogue photos that are in Git. It also skips images saved in the last two minutes, because the app may still be writing them. A later run copies them.

Check `/home/deploy/backups/backup.log` for `WARNING` lines. The next run retries failed uploads. Reserve `store-*.db` for snapshots. The script manages every matching file at the top level of the backup folder and bucket.

The script never deletes or overwrites PDFs or images in B2. B2 keeps PDFs and images that staff replace or delete. A snapshot may list a PDF or image that staff replaced before it reached B2.

Before uploading any production PDFs, run the backup script on the VPS and confirm that the test PDF appears in the B2 bucket.

### Restore

On a new server, **restore before adding the backup cron entry**. Restore within 30 days, before the script deletes the old server's snapshots from B2.

If the server still has its files, **copy `data/documents`, `data/imgs` and `data/instagram` somewhere safe first**. The restored database omits later uploads. On the next PDF upload, the app deletes PDFs in `data/documents` if they're over a day old and missing from the database. On the next book cover upload, it does the same with book covers in `data/imgs`.

1. Run `rclone lsf b2:albahar-perfumes-backups --files-only` to list snapshots. Set `SNAPSHOT` to the filename you choose, then run:

   ```bash
   SNAPSHOT=store-YYYYMMDD-HHMMSS-XXXXXXXX.db
   rclone copy "b2:albahar-perfumes-backups/$SNAPSHOT" /tmp/ &&
     sqlite3 "file:/tmp/$SNAPSHOT?mode=ro&immutable=1" "PRAGMA integrity_check; SELECT count(*) || ' orders' FROM orders;"
   ```

   Continue only if you see `ok` and the expected order count.
2. Stop the app, move the current database to a dated `pre-restore` folder in your home directory and install the snapshot:

   ```bash
   cd ~/Albahar-Perfumes-Ecommerce && ls "/tmp/$SNAPSHOT" && docker compose stop app &&
     SAFE=~/pre-restore-$(date +%Y%m%d-%H%M%S) && mkdir "$SAFE" &&
     find data -maxdepth 1 -name 'store.db*' -exec mv -t "$SAFE" {} + &&
     cp "/tmp/$SNAPSHOT" data/store.db && echo "Database restored"
   ```

   Continue only if you see `Database restored`.
3. Copy PDFs from B2 and check names and sizes against the snapshot:

   ```bash
   rclone copy b2:albahar-perfumes-backups/documents data/documents --checksum
   LISTED=$(sqlite3 "file:/tmp/$SNAPSHOT?mode=ro&immutable=1" "SELECT file_key || ' ' || size || ' ' || title_en FROM product_documents UNION ALL SELECT file_key || ' ' || size || ' ' || title_en FROM library_books") &&
     echo "$LISTED" | while read -r key size title; do
       [ -z "$key" ] || [ "$(stat -c %s "data/documents/$key" 2>/dev/null)" = "$size" ] || echo "MISSING: $title ($key)"
     done && echo "PDF check finished"
   ```

   Continue when you see `PDF check finished`. After the restore, upload each `MISSING` PDF again in the admin.

   For older snapshots, follow the instruction for the error you see:

   - `no such table: library_books`: The snapshot predates the Perfume library. In the SQL query, keep only the first `SELECT`, ending at `FROM product_documents`. Run step 3 again.
   - `no such table: product_documents`: The snapshot predates Product documents. Go to step 4.
4. Copy the uploaded images from B2. The commands skip catalogue photos, because the Git checkout already has them. They restore the newest version of each Instagram image in B2, even if the app saved it after the snapshot. They keep any newer version that is already on the server.

   ```bash
   mkdir -p data/imgs data/instagram && PHOTOS=$(mktemp) &&
     git -C data/imgs ls-files > "$PHOTOS" &&
     rclone copy b2:albahar-perfumes-backups/imgs data/imgs --checksum --exclude-from "$PHOTOS" &&
     FOLDERS=$(rclone lsf b2:albahar-perfumes-backups/instagram --dirs-only) &&
     echo "$FOLDERS" | sort | while read -r folder; do
       [ -z "$folder" ] || rclone copy "b2:albahar-perfumes-backups/instagram/$folder" data/instagram --update --checksum || exit 1
     done && echo "Images restored"
   ```

   Continue when you see `Images restored`. If rclone reports `directory not found`, B2 has no images of that kind. For `imgs`, delete the `rclone copy` line for `imgs` and run step 4 again. For `instagram`, go to step 5.
5. Start the app. Check for `{"ok":true}`, then open an order in the admin, a PDF on a product page, a product with uploaded images and the Instagram images on the homepage.

   ```bash
   docker compose start app
   curl http://localhost:3001/api/health
   ```

To test in temporary folders on Linux, install `sqlite3` and `rclone`, then run `bash scripts/backup-db.test.sh`.

See Step 13 of `VPS-SETUP.md` for setup, cron and restore steps. Git ignores this local file.

To reset the database during development:

```bash
rm data/store.db
npm run dev   # fresh DB will be created and seeded automatically
```

---

## External Service Setup

### uPayments (Kuwait payment gateway)

1. Create an account at [uPayments](https://upayments.com)
2. Get your API key from the merchant dashboard
3. Use a separate sandbox key and signing secret for test payments.
4. Test cards: KNET `8888880000000001`, Mastercard `5123450000000008` (expiry `01/39` = approved, `05/39` = declined)

### Armada Delivery

1. Create an account at [business.armadadelivery.com](https://business.armadadelivery.com)
2. Go to Automated Ordering → API Keys
3. Copy the `main_...` API key and UUID secret
4. Find branch IDs under Branches section
5. After deployment, paste `https://albaharperfumes.com/api/delivery/webhook` into the webhook URL field and enable all 5 events (Accepted, En_route, Completed, Failed, Canceled)
6. Set `ARMADA_WEBHOOK_SECRET` only if the sender supplies the matching header. After acknowledgment, the server reads the delivery or wallet directly from Armada. A conflicting status, failed lookup or unverified order association leaves the order unchanged. Check the provider dashboard for unresolved bookings before retrying.
7. Billing is **prepaid**: Armada rejects new deliveries when the wallet is below the minimum fee (1.500 KWD), so keep it topped up. Set a low-balance threshold in the dashboard to get a `wallet.balance_low` webhook (sent to WhatsApp).

### Pack N Move (international)

1. Ask Pack N Move for a production API key. The API documentation is at [dev.pnm-ics.com](https://dev.pnm-ics.com/api/documentation).
2. Create the store's own address with `POST /address_books` and copy its ID.
3. Set `PNM_API_URL`, `PNM_API_KEY` and `PNM_SHIPPER_ID`, then restart the server.
4. Complete the [international launch checklist](#international-launch-checklist) before you open a country.

Pack N Move sends no webhooks. The server asks for the status of up to 40 parcels every 30 minutes. An event that arrives late never moves a parcel back a step.

### WhatsApp notifications (Kapso)

The store sends each owner the customer name, email, total, products and address when an online payment succeeds or a customer places a cash order. Staff select a pickup branch and choose "Packed, book courier" on the confirmed order. Armada driver assignment triggers a separate WhatsApp alert. Contact form submissions and later delivery updates also send messages through [Kapso](https://kapso.ai).

The cash limit in Store settings applies to the final total after discounts and delivery. The default is KD 100. A cash order starts with payment pending. Armada collects the total and the store records payment when Armada confirms delivery.

Settlement stays Pending until Armada transfers the cash. Staff with the "Mark settlements received" permission can filter Orders by payment method and settlement, select pending cash orders on one page, enter the transfer date in Kuwait and choose "Mark received". If any order is no longer eligible, the store rejects the whole selection. Each order's history records the staff member and the transfer date.

Customers can choose "Track order" on their profile or confirmation page. Guests can save the signed link on their confirmation page. Tracking shows fulfilment times in Kuwait time and the courier link after dispatch. Orders imported without a transition time show their status without an estimated time.

To cancel an order, choose "Cancel" on the order. If a driver is booked, the store cancels the delivery first. If Armada refuses, staff see the reason and the order stays open. Cancellation restores stock only if the order never left the branch.

If booking times out, use "Check booking" with the delivery code in Armada. The server checks the delivery against the current booking reference. A missing code does not clear the hold. If Armada confirms that it created no delivery for that reference, record the confirmation under "Armada confirmed there is no booking" and release the hold. For a failed delivery, return the order to Confirmed and book a new courier.

1. Create a Kapso account and project (Free plan: 1 connected number, 2,000 messages per month)
2. Connected numbers → Connect new number → **WhatsApp Business App** (coexistence), and scan the QR code from the WhatsApp Business App on the business number. The owner keeps using the app on that number
3. Set `KAPSO_PHONE_NUMBER_ID` to the connected number's ID (WhatsApp → Phone numbers)
4. Create a project API key under Integrations → API keys and set `KAPSO_API_KEY`
5. Set `WHATSAPP_NOTIFY_NUMBER` to the number that should receive the notifications (country code + number). It must be a different number from the business number: WhatsApp cannot message its own number
6. From that number, send any WhatsApp message to the business number. This opens the 24-hour window that free-form messages need
7. Run `server/node_modules/.bin/tsx test-kapso.ts` from the project root to send a test notification

**The 24-hour window.** WhatsApp only delivers free-form messages to someone who messaged the business number in the last 24 hours. Outside that window a pre-approved template is required. To keep notifications arriving on quiet days, create a template in Kapso (category **Utility**, language **Arabic (ar)**, one positional body variable with fixed text before and after it), wait for Meta to approve it, and set `KAPSO_TEMPLATE_NAME` to its name. For example:

```
إشعار من متجر البحر للعطور:
{{1}}
راجع لوحة التحكم للتفاصيل.
```

The template version of a notification is the same content on a single line (template variables cannot hold line breaks) and is cut at 900 characters. Meta bills each template message at the utility rate; free-form messages are free up to Meta's monthly allowance of 1,000 per number.

### Resend (transactional email)

1. Create an account at [resend.com](https://resend.com) and verify the sending domain (`albaharperfumes.com`)
2. Create an API key and set `RESEND_API_KEY` in `.env`
3. Ask the domain owner to publish the SPF and DKIM records supplied by Resend for `albaharperfumes.com`. Check verification before the release tests in #66.

Staff with `view_orders` can download invoices, copy a private link or send it to the order email or WhatsApp number. WhatsApp opens a draft on the staff member's device. Order history records the handoff, not delivery. Email history records acceptance by Resend. Links expire 30 days after delivery, or after order creation until delivery. After expiry, a staff replacement lasts 30 days from issue.

### Sentry (error tracking)

1. Create a project at [sentry.io](https://sentry.io) (free tier: 5,000 events/month)
2. Set `SENTRY_DSN` (server) and `VITE_SENTRY_DSN` (client) in `.env`

---

## Production Deployment

The app runs as two Docker containers via Compose - `app` (Node API + built client) and `elasticsearch` (product search) - behind Nginx with Cloudflare in front.

**Requirements:**

- Ubuntu 24.04 VPS (minimum 2GB RAM, 20GB storage)
- Docker + Docker Compose installed
- Nginx installed
- Cloudflare account with domain connected

**Hard-required environment variables in production** — the server exits at boot if any of these is missing (`server/src/index.ts`):

- `TOKEN_SECRET` — real random value (`openssl rand -hex 32`; placeholder values are rejected)
- `UPAYMENTS_API_KEY`
- `ALLOWED_ORIGIN`
- `SERVER_URL` — must start with `https://albaharperfumes`

**Deploy:**

```bash
# Clone and configure
git clone https://github.com/Killerbee663/Albahar-Perfumes-Ecommerce.git
cd Albahar-Perfumes-Ecommerce
nano .env   # paste production values

# Build and start
docker compose up -d --build

# Check health
curl http://localhost:3001/api/health
# Expected: {"ok":true}
```

**Update production:**

```bash
bash scripts/deploy.sh
```

It backs up the database, pulls `main`, rebuilds and waits for the health check. Everything the store's staff create in the admin (products, text, orders, product and Instagram images) lives in `data/`, a mounted volume that a rebuild never touches.

**View logs:**

```bash
docker compose logs -f
```

**Nginx** is configured as a reverse proxy forwarding `albaharperfumes.com`.

**SSL** is handled via Cloudflare Origin Certificate (15-year validity) with Cloudflare SSL/TLS set to Full (strict).

---

## Branching Strategy

| Branch | Purpose                                                          |
| ------ | ---------------------------------------------------------------- |
| `main` | Production — deployed to the VPS with `git pull` + `docker compose up -d --build` |
| `dev`  | Development / staging — test changes here before merging to main |

Workflow: feature branch → merge to `dev` → test → merge `dev` into `main` → deploy.

---

## API Overview

JSON API responses follow this shape:

- Success: `{ "ok": true, "data": ... }`
- Error: `{ "ok": false, "error": "..." }`

Invoice downloads return a private PDF attachment. An invalid or expired guest link opens a plain text 404 with instructions to contact the store.

| Method | Path                     | Auth     | Description                        |
| ------ | ------------------------ | -------- | ---------------------------------- |
| GET    | `/api/health`            | None     | Health check                       |
| POST   | `/api/auth/signup`       | None     | Register customer                  |
| POST   | `/api/auth/login`        | None     | Login                              |
| GET    | `/api/products`          | None     | List products (paginated, max 100) |
| GET    | `/api/products/:id`      | None     | Single product                     |
| GET    | `/api/categories`        | None     | List categories                    |
| GET    | `/api/search/suggest`    | None     | Search suggestions (Elasticsearch, FTS5 fallback) |
| GET    | `/api/blog`              | None     | List published blog posts (latest 20) |
| GET    | `/api/blog/:slug`        | None     | Single blog post by slug           |
| GET    | `/api/places/autocomplete` | None   | Kuwait address autocomplete (Nominatim proxy) |
| GET    | `/api/orders`            | Customer | Customer order history             |
| GET    | `/api/orders/:id/tracking` | Customer or signed guest | Show fulfilment progress for one order |
| GET    | `/api/orders/:id/invoice` | Customer | Download the order invoice in `lang=ar` or `lang=en` |
| GET    | `/api/orders/:id/invoice-link` | Signed guest | Get a link during the original access window |
| GET    | `/api/orders/:id/guest-invoice` | Invoice token | Download without signing in |
| GET    | `/api/admin/orders/:id/invoice` | View orders | Download any order invoice |
| POST   | `/api/admin/orders/:id/invoice-link` | View orders | Create a private link |
| POST   | `/api/admin/orders/:id/invoice-email` | View orders | Email a link to the customer |
| POST   | `/api/admin/orders/:id/invoice-whatsapp` | View orders | Prepare the customer message for WhatsApp |
| POST   | `/api/admin/orders/settlements` | Staff | Mark pending cash orders received with `order_ids` and `received_on` |
| GET    | `/api/addresses`         | Customer | Saved addresses                    |
| GET    | `/api/reviews`           | None     | Product reviews                    |
| POST   | `/api/coupons/validate`  | None     | Validate a discount code           |
| POST   | `/api/checkout`          | Guest or customer | Start online payment or confirm a cash order |
| PATCH  | `/api/admin/orders/:id/status` | Staff | Change fulfilment or cancel the order and its delivery |
| POST   | `/api/admin/orders/:id/refusal` | Staff | Record a refusal once per failed delivery. Two refusals block cash for the delivery phone. |
| POST   | `/api/admin/orders/:id/clear-cash-block` | Staff | Reset refusals for the phone and restore cash on delivery |
| POST   | `/api/admin/orders/:id/returns` | Staff | Receive sealed items at a branch within the return window and restore stock |
| POST   | `/api/admin/orders/:id/refunds` | Staff | Record money already returned to the customer |
| POST   | `/api/admin/orders/:id/check-refund` | Staff | Verify a pending refund against uPayments before counting it toward the order total |
| GET    | `/api/payment/return`    | None     | uPayments redirect handler         |
| GET    | `/api/payment/status`    | Signed   | Payment status poll (return page)  |
| GET    | `/api/payment/order-items` | Signed | Order items for post-payment review popup |
| POST   | `/api/payment/webhook`   | None     | uPayments webhook                  |
| POST   | `/api/payment/refund`    | Staff    | Request a uPayments refund with up to two decimal places |
| GET    | `/api/shipping/destinations` | None | Open countries with their delivery estimate and duties terms |
| POST   | `/api/shipping/quote`    | None     | Delivery fee, duties and blocked products for a cart sent abroad |
| POST   | `/api/admin/orders/:id/shipment` | Staff | Pack an international order and book Pack N Move |
| POST   | `/api/admin/orders/:id/shipment/refresh` | Staff | Read the latest tracking from Pack N Move |
| POST   | `/api/admin/orders/:id/shipment/link` | Staff | Attach the shipment number of a booking that Pack N Move did not confirm |
| POST   | `/api/admin/orders/:id/shipment/cancellation` | Staff | Record the decision of Pack N Move on a cancellation |
| POST   | `/api/admin/orders/:id/customs` | Staff | Record the customs status |
| GET    | `/api/admin/orders/:id/commercial-invoice` | View orders | Download the customs invoice |
| GET    | `/api/admin/destinations` | Edit store settings | Read every country, open or closed |
| PUT    | `/api/admin/destinations/:country` | Edit store settings | Save the rates and terms of one country |
| GET, PUT | `/api/admin/products/:id/shipping` | Edit products and stock | Customs details and parcel sizes of a product |
| POST   | `/api/delivery/estimate` | None     | Armada fee estimate for an address |
| GET    | `/api/settings`          | None     | Public store settings              |
| PATCH  | `/api/admin/settings`    | Admin    | Save store settings                |
| POST   | `/api/delivery/dispatch` | Admin    | Pack and book an Armada courier    |
| POST   | `/api/delivery/check`    | Admin    | Verify a booking by delivery code  |
| POST   | `/api/delivery/confirm-absent` | Admin | Record confirmation of no booking and release the timed-out attempt |
| POST   | `/api/delivery/webhook`  | None     | Armada webhook                     |
| POST   | `/api/contact`           | None     | Contact form submission            |
| GET    | `/documents/:id`         | None     | Open a published product document. Add `?download` to download the PDF. |
| GET    | `/api/library`           | None     | List published Library books in the order staff chose. |
| GET    | `/documents/library/:slug` | None   | Open a published Library book as a PDF. Add `?download` to download it. |
| GET    | `/sitemap.xml`           | None     | XML sitemap                        |
| GET    | `/robots.txt`            | None     | Robots file                        |
| GET    | `/api/admin/*`           | Admin    | Admin management routes            |

---

For branch returns and manual refunds, send `If-Match` with the latest order history event ID in double quotes, or `"0"` for an empty history. If the server returns 412, refresh the order and review the last action before retrying.

## Admin on a phone

The five main pages are at the bottom of the screen: Today, Orders, Stock, Customers and Offers. The menu button at the top opens the other pages. Staff see only the pages their permissions allow.

- **Today** totals the orders first confirmed today in Kuwait time, after discounts and including delivery fees. It leaves out cancelled orders and does not subtract refunds. "Pending settlements" is cash that Armada collected and has not transferred yet. It includes cash for orders that customers returned later.
- **Stock** changes the price and quantity of each size. If an order changes the stock during an edit, the save stops and shows the new quantity. Open a product to change its text, photos, sizes and documents.
- **Customers** finds a customer by name, email or part of a phone number. It needs the "View orders" permission. Staff need "Edit wholesale prices" to change the "Wholesale customer" setting. It applies only to manual orders.
- **Offers** holds sales and discount codes.

## International shipping

Staff with "Edit store settings" open **International shipping** in the admin. Each country has its own rates, delivery estimate, exchange rate, free delivery amount and duties terms. A country can open only when it has rates, both estimates and an exchange rate, and the international policy is published. The shop shows no country choice while every country is closed.

1. Open each product and complete its shipping details: customs code, origin, contents, agarwood, allowed countries and the packed weight and size of each unit. Shoppers abroad cannot order a product until this is complete.
2. The fee uses the actual weight or the size weight (cm³ / 5000) of the whole parcel, whichever is higher. It never uses the Kuwait delivery fee or free delivery amount.
3. Customers abroad pay online in KWD. The total in their own currency is approximate. The server asks uPayments for its card page, because KNET takes only Kuwaiti cards.
4. On a confirmed order, staff book Pack N Move, then print the shipping label and the commercial invoice. If Pack N Move sends no label, staff print it in its portal. The order shows any error from the courier that Pack N Move uses.
5. If Pack N Move does not confirm a booking, staff look for the order reference in its portal. They enter the shipment number, or release the hold if the portal has no shipment. The server never books again by itself.
6. Pack N Move reviews every cancellation. The order and its stock stay as they are until staff record the decision. If a cancellation gets no answer, the parcel cannot leave the store until staff record the decision or cancel again. A "Cancelled" event in the tracking never frees a parcel by itself. In the store, the parcel waits until staff check the portal and record what they see. After dispatch, staff check the portal and record the failed delivery.
7. For a return from abroad, staff enter the date the customer asked for it. That date must be within the return window. The parcel itself can arrive later.

### International launch checklist

This list comes from section 9 of the requirements brief. It is not legal advice. Confirm each point for each country with Pack N Move, a customs broker and a lawyer.

- [ ] The store has a production API key, a shipper address and agreed rates. The demo account has no rate card, so the app uses the rates that staff enter.
- [ ] Pack N Move confirmed how to declare one parcel with products of different origins. The app declares the origin with the highest value and lists every origin on the commercial invoice.
- [ ] Pack N Move confirmed who pays duties in each country (DAP or DDP) and how it bills the store for DDP.
- [ ] uPayments confirmed that the merchant account accepts foreign cards and the `cc` card page. One real order proved it.
- [ ] **B1, agarwood.** The CITES authority in Kuwait and in each country confirmed which oud products need a permit. Bakhoor is sold as chips, which the retail exemption does not cover.
- [ ] **B2, alcohol.** Pack N Move accepted alcohol-based perfume in writing, with its packaging, labels, quantity limits and safety data sheets.
- [ ] **B3, export.** The store has the steps for the export declaration and the certificate of origin.
- [ ] **B4, import duties.** The duties terms at checkout match what the courier collects.
- [ ] **B5, cosmetics rules.** The broker checked registration, labelling and importer rules, for example SFDA in Saudi Arabia.
- [ ] **B6, restricted countries.** Pack N Move serves every open country, and each country allows the products sent there.
- [ ] **B7, consumer rights.** The lawyer approved the international returns text for each country.
- [ ] **B8, personal data.** The published privacy policy names Pack N Move and covers the privacy laws of each country.
- [ ] **B9, tax invoices.** The accountant confirmed whether the store must register for tax abroad.
- [ ] **B10, insurance.** The store knows Pack N Move's liability limits and claim period, and decided whether valuable oud needs extra cover.
- [ ] The published shipping policy no longer says that the store delivers only within Kuwait, and the returns policy and terms link to the international policy. Add those links after you publish it, because a page cannot be published while it links to an unpublished policy. An upgrade never changes policy text that is already in the admin.

## Campaign pages

Staff with the "Manage pages and content" permission open **Pages** in the admin. The list shows the homepage and every campaign page.

1. Select **Create campaign page**. For a link like `/p/ramadan-2027`, enter `ramadan-2027` in **Page link**. You cannot change the link after you create the page.
2. Enter the search title in Arabic and English, then select **Create page**. The page stays hidden until you publish it.
3. Select **Edit sections** and add at least one section. The editor is the same as the homepage editor, but campaign pages show photos only.
4. Select **Publish** and confirm. Return to **All pages** and select **Copy link** to use the link in ads.
5. When the campaign ends, select **Unpublish**. The link then shows "Page Not Found". The sections stay as a draft, so staff can publish the page again.

Under **Search results**, you can edit the search title and optional description in both languages. On a published page, these changes take effect as soon as you select **Save**. You do not need to select **Publish**. The homepage uses its standard title and description until staff save their own.

## Homepage campaigns

Staff with `manage_pages_and_content` can open `/admin/homepage`. The homepage has one shared draft. Check its author before replacing it. Review the title, button, image description and destination in Arabic and English on both screen sizes. Only staff with editing permission can open a preview link. It expires after 15 minutes or the next save. Signing in through a preview keeps guest favourites on the device, including in other open shop tabs. A regular shop sign-in merges them into the shopper's account.

For a product row, choose and arrange up to eight products, or show the newest products in one category or on Sale. For category and Sale rows, set a limit of four or eight. Sold-out products stay visible. The shop hides deleted products, but the editor marks them in your list until you remove them. The Reviews section shows the newest approved reviews, with a limit of three or six. Each comment must contain at least one letter or number. The homepage shows the reviewer's first name and last initial, such as "Faisal M." or "فيصل م." The server never sends the full account name to the homepage. If it cannot shorten the name in the shopper's language, it tries the account name in the other language. If neither works, the homepage shows "Customer" in English and "عميل" in Arabic. The shop updates both sections on each visit and hides them while empty. You do not need to republish when a Sale ends or a review loses approval. Put Reviews or FAQ last in the list to show them at the bottom of the page. All other sections appear above the house collection.

Publish updates both languages together. Discard removes the draft and leaves the published campaign in place. To reverse a publication, restore the previous version as a draft, check its preview and publish again. If the linked product or category has been deleted, choose a new destination before publishing. Keep the original media files. The database holds the uploaded media alongside the campaign, so include it in capacity estimates and backups.

### Video delivery

The homepage shows a self-hosted poster first. On phones, the shop requests the movie only after the shopper presses Play. A separate phone crop can have its own movie or just a photo. On desktop, the muted film plays once after page load when the hero is visible. It pauses off screen. Reduced motion and data saver require manual play. Other public pages do not load a campaign movie.

When replacing the original house artwork, start with the main campaign file. The editor can use that file on both screens. Enable separate phone media to choose a different crop or poster. Leave the phone movie empty to keep the phone campaign still. Review both captions and the button destination after changing the main file.

The store setting `homepageVideoEnabled` starts off. Staff with `edit_store_settings` can turn it off to keep the published poster and text without changing the campaign. Staff can still play a preview. Before enabling a new film, compare several cold mobile loads with the same campaign and the switch in each position. Keep it off if median LCP rises more than 10%, CLS reaches 0.1, or the median performance score falls by more than five points. Check for zero movie requests before a tap and verify playback after the tap.

The [G1 mobile test record](performance/2026-12-21-g1.md) includes the measured switch cost, a comparison with the previous homepage, and the release decision for the house film.

### Upload limits

`POST /api/admin/homepage/upload` accepts one multipart `file`. Photos can be JPEG, PNG or WebP up to 8 MiB. Movies can be MP4 or WebM up to 40 MiB. The server processes video locally. Use short silent clips and a poster that communicates the offer without playback.

Before release, check the entire proxy path. The setup example uses `client_max_body_size 20M`, which rejects larger clips before they reach the app. Give only the exact upload location `41M` for the file and multipart overhead. Preserve the existing host, forwarding and access rules on this location. Keep all other request limits unchanged. The isolated QA proxy uses the same exception.

```nginx
location = /api/admin/homepage/upload {
    client_max_body_size 41M;
    proxy_pass http://127.0.0.1:3001;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

## Product documents

Staff with `manage_documents_and_library` can upload and publish product documents at `/admin/documents`. In the product editor, they can upload a PDF or choose existing documents. Changes to the document list save immediately, even if staff leave without saving the product.

Customers can open a document only after staff publish it. When staff replace a published PDF, the same public link opens the current file until the upload finishes. It then opens the new file. If staff unpublish or delete the document, the link opens the shop's 404 page.

Each PDF can be up to 15 MiB. The server checks the file size and the `%PDF-` signature. To detect incomplete PDFs, it looks for `startxref` followed by a positive offset and `%%EOF` near the end of the file. The Nginx setting `client_max_body_size 20M` leaves room for the rest of the request.

## Localisation

The app supports Arabic and English with full RTL layout for Arabic.

Translation files are in `client/src/i18n/`:

- `ar/messages.po` and `en/messages.po` hold every text outside `client/src/pages/admin`. Shoppers download only their own language.
- `admin/ar/messages.po` and `admin/en/messages.po` hold the texts of `client/src/pages/admin`. Only the staff app downloads them.

`npm run i18n:extract` decides where a text belongs. A text that both use is in both.

To add new translatable strings:

```bash
npm run i18n:extract   # finds all t() calls and updates .po files
# Edit the .po files to add translations
npm run i18n:compile   # compiles .po files to .mjs catalogs used at runtime
```

All user-facing strings must use `t()` from `useLingui()` — never hardcode Arabic or English text in JSX.

---

## Testing

```bash
# Run all tests
npm run test

# Client tests only (Vitest)
npm run test --prefix client

# Server tests only (node:test)
npm run test --prefix server
```

Server tests use in-memory SQLite (`:memory:`) — they never touch the real database.

CI uses Node 22 to lint, typecheck and test both projects. It builds the client and runs the isolated purchase and locale checks in Chromium, Firefox and WebKit. To run the browser checks locally after installing client dependencies:

```bash
cd client
npm run i18n:compile
npx playwright install --with-deps chromium firefox webkit
npx playwright test -c e2e/isolated.config.ts --fully-parallel --workers=3
```

### Mobile layout shift

Use Node 22.19 or newer. Run `npm ci`, `npm ci --prefix client` and `npm ci --prefix server` at the repository root. Install Chromium with `npx playwright install chromium` in `client`. Then run this command at the root:

```sh
npm run perf:mobile
```

The command builds an isolated production client in `client/dist/mobile-lab` and serves it on `127.0.0.1:53137`. Set `MOBILE_LAB_PORT` to choose another free port. The lab uses local images, a synthetic catalogue without Instagram posts, one review and a one-item guest cart. It delays API replies by 300 ms and fonts by 150 ms so the first layout can paint. It needs no credentials or database.

Lighthouse runs the mobile performance profile three times per page and language with fresh browser storage. The lab checks the route, language, page content and product image before accepting a run. It writes `mobile-<UTC timestamp>.md` at the root with the individual values and medians. A median CLS of 0.1 or higher fails the command after it saves the report. Compare runs on the same machine with the same fixtures and browser.

The lab then scrolls once to the bottom of the homepage, and of a product opened from the listing, three times per language with slower replies. Chromium's scroll anchoring is off for these visits, because it hides movement that shoppers on older iPhones see. The same limit applies.

See the [December 18 baseline](performance/2026-12-18-baseline.md) and [before and after comparison](performance/2026-12-18-comparison.md). To reproduce the baseline after a squash merge, use a separate checkout of `0e43cec`. Copy `package.json`, `package-lock.json`, `scripts/mobile-lab.mjs` and `scripts/mobile-fixtures.mjs` from the merge into that checkout before following the setup steps above.

### Isolated staging

Run `bash scripts/qa.sh up` at the repository root with Docker Compose and Linux containers. The script builds the committed revision, so commit changes before testing them. It archives only the app sources, build files and tracked images. It uses a dedicated SQLite volume and Elasticsearch service. The container network blocks external calls. Provider keys and the local `.env` are excluded.

Open `http://127.0.0.1:15386/` and `/?lang=en` in separate fresh browser contexts. Check the hero image, search in each language, load more products, open a product, and use Back. Run mobile Lighthouse on `/`, `/products` and a product detail URL. Record LCP, CLS and contrast for each. Run `bash scripts/qa.sh down` to stop the project and keep its database. Use synthetic customers only.

### Provider and device checks

Keep provider tests separate from local staging. Use a disposable database and a private test receiver with HTTPS. Never point sandbox callbacks at the live store.

* For uPayments, set `UPAYMENTS_ENVIRONMENT=sandbox`, `UPAYMENTS_API_KEY` and `UPAYMENTS_SECRET` in the test process. Leave delivery credentials unset. Use the [sandbox cards](https://developers.upayments.com/reference/test-cards) and the Mastercard test emulator. Verify the order, merchant reference, KWD amount and currency on the signed status response. The card session ID can differ from the checkout session ID. Replay the callback and check that the order confirms once. Submit one refund through the admin route. Query `check-refund` with the original transaction's `refund_order_id`. A pending refund is not proof of settlement.
* For Armada, use a separate Test mode account, branch and callback URL. Verify `test_mode: true` and compare the simulated delivery code and status with the signed lookup. Confirm the order advances once per change. The offline checks in `server/src/tests/delivery-webhook.test.ts` cover conflicting reports, unavailable reads, repeated IDs and low balances.
* For Pack N Move, use the demo address and key with a disposable database and invented recipients. Book one order, read its tracking, open the label and request a cancellation. The offline checks are in `server/src/tests/international.test.ts`.
* Use a test Resend key and inbox for password reset. Use a separate Kapso sender and test recipient for order and delivery notifications. Verify receipt and check that a repeated callback sends no duplicate.
* For recovery, create a SQLite `.backup` of a synthetic database. Use `rclone copyto` with a dedicated test bucket and unique object name. Download to a new file, compare checksums, run `PRAGMA integrity_check` and compare order and stock counts. The scheduled backup script targets production.
* On a physical iPhone, open the HTTPS test site in Safari. Check both languages, saved theme, keyboard and address entry, product navigation, payment return and Back. Then follow **Install app** in the admin. Check the home screen icon, login, logout and the offline page. Record the iOS version and result separately from WebKit CI.

---

## Pre-Launch Checklist

- [ ] `TOKEN_SECRET` set to a strong random value (`openssl rand -hex 32`)
- [ ] `UPAYMENTS_API_KEY` set to production key
- [ ] `UPAYMENTS_SECRET` set (HMAC request signing, mandatory from 2027-01-01)
- [ ] `UPAYMENTS_ENVIRONMENT=production`
- [ ] `SERVER_URL=https://albaharperfumes.com`
- [ ] `ALLOWED_ORIGIN=https://albaharperfumes.com`
- [ ] `ADMIN_PASSWORD` set to a strong password
- [ ] The owner has changed the initial password under **Staff > Change my password**
- [ ] Armada Test mode flipped OFF in dashboard
- [ ] Armada webhook URL registered in dashboard and wallet topped up (prepaid, minimum 1.500 KWD per delivery)
- [ ] If configured, `ARMADA_WEBHOOK_SECRET` matches the header sent by the provider
- [ ] DNS propagated and confirmed on dnschecker.org
- [ ] SSL certificate active (Cloudflare Origin Certificate)
- [ ] `curl https://albaharperfumes.com/api/health` returns `{"ok":true}`
- [ ] Payment flow tested from Kuwait IP with real KNET card
- [ ] Delivery dispatch tested from admin panel
- [ ] WhatsApp notifications confirmed working
- [ ] Sentry receiving events
- [ ] rclone `b2` remote configured on the VPS, backup cron installed, and one restore from B2 tested

---

## License

Private — all rights reserved. Built under contract for AlBahar Perfumes, Kuwait.  
Developer: MHD Tarek Tawila  
Contract date: May 25, 2026
