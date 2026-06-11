# Al Bahar Perfumes — E-Commerce Platform

A full-stack, bilingual (Arabic/English) e-commerce store built for [Al Bahar Perfumes](https://albaharperfumes.com), a Kuwait-based luxury oud and perfume retailer. A custom-built platform with full ownership, no subscription fees, and deep integration with Kuwait-local payment and delivery services.

---

## Live Site

**Production:** https://albaharperfumes.com  
**Repository:** https://github.com/Killerbee663/Albahar-Perfumes-Ecommerce

---

## Tech Stack

| Layer            | Technology                                                     |
| ---------------- | -------------------------------------------------------------- |
| Frontend         | React 18, TypeScript, Vite, TailwindCSS, LinguiJS (AR/EN i18n) |
| Backend          | Node.js, Express, TypeScript                                   |
| Database         | SQLite via better-sqlite3                                      |
| Search           | SQLite FTS5 (full-text search, Arabic + English)               |
| Payments         | uPayments (KNET, Visa, Mastercard, Apple Pay, Google Pay)      |
| Delivery         | Armada Delivery API v2                                         |
| Notifications    | CallMeBot (WhatsApp)                                           |
| CDN / Security   | Cloudflare (proxy, DDoS, SSL)                                  |
| Error Tracking   | Sentry (client + server)                                       |
| Containerisation | Docker + Docker Compose                                        |
| Hosting          | Contabo VPS, Ubuntu 24.04, Nginx reverse proxy                 |

---

## Features

- Bilingual storefront — full Arabic (RTL) and English (LTR) support with instant toggle
- Product catalog with categories, filters, FTS5 search in both languages
- Shopping cart with coupon/discount code support
- Single-page checkout with uPayments hosted gateway
- Order management with real-time delivery dispatch via Armada (3 Kuwait branches)
- Customer accounts — order history, saved addresses
- Product reviews and ratings
- Admin CMS dashboard — products, orders, coupons, categories, users, reviews
- B2B wholesale system with draft orders and Net 30/60 payment terms
- Instagram feed integration (admin-managed, locally cached thumbnails)
- WhatsApp notifications for new orders and contact form submissions via CallMeBot
- Contact Us page and Complaints page routing to WhatsApp
- NDA request form
- Sentry error monitoring on both client and server

---

## Project Structure

```
/
├── client/                  # React + Vite frontend
│   ├── src/
│   │   ├── components/      # Shared UI components
│   │   ├── contexts/        # React contexts (Auth, Cart, Locale)
│   │   ├── lib/             # API client, types, utilities
│   │   ├── locales/         # LinguiJS translation catalogs (ar, en)
│   │   └── pages/           # Page components + admin pages
│   └── vite.config.ts
├── server/                  # Express backend
│   ├── src/
│   │   ├── db/              # SQLite schema, migrations, seed
│   │   ├── lib/             # Shared libs (Armada, WhatsApp, order logic)
│   │   ├── middleware/       # Auth middleware
│   │   └── routes/          # API route handlers
│   └── package.json
├── data/                    # SQLite database files (gitignored)
├── docker-compose.yml
├── Dockerfile
└── .env                     # Environment variables (gitignored)
```

---

## Prerequisites

- **Node.js** `>=20.0.0` (production Docker image uses `node:22-alpine`)
- **npm** `10.x` (ships with Node 22)
- **Docker** + **Docker Compose** (for production deployment)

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
cp .env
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

| Script                 | Description                                      |
| ---------------------- | ------------------------------------------------ |
| `npm run dev`          | Start both client and server in development mode |
| `npm run build`        | Build client for production                      |
| `npm run typecheck`    | Run TypeScript checks on both client and server  |
| `npm run test`         | Run full test suite (client + server)            |
| `npm run lint`         | Lint both client and server                      |
| `npm run i18n:extract` | Extract translation strings from source          |
| `npm run i18n:compile` | Compile translation catalogs                     |

### Client (`cd client`)

| Script                 | Description                            |
| ---------------------- | -------------------------------------- |
| `npm run dev`          | Start Vite dev server on port 5173     |
| `npm run build`        | Production build to `client/dist/`     |
| `npm run preview`      | Preview production build locally       |
| `npm run typecheck`    | TypeScript check                       |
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

| Variable                    | Description                                                                                 |
| --------------------------- | ------------------------------------------------------------------------------------------- |
| `TOKEN_SECRET`              | JWT signing secret — generate with `openssl rand -hex 32`. Required in production.          |
| `ADMIN_EMAIL`               | Admin account email — used on first DB seed only                                            |
| `ADMIN_PASSWORD`            | Admin account password — used on first DB seed only                                         |
| `ALLOWED_ORIGIN`            | CORS allowed origin (`http://localhost:5173` in dev, `https://albaharperfumes.com` in prod) |
| `SERVER_URL`                | Public server URL used for payment callback URLs                                            |
| `DELIVERY_FEE`              | Delivery fee amount in KWD (server-side)                                                    |
| `VITE_DELIVERY_FEE`         | Delivery fee amount in KWD (client-side, must match `DELIVERY_FEE`)                         |
| `VITE_WHATSAPP_NUMBER`      | WhatsApp business number shown to customers (with country code, no +)                       |
| `UPAYMENTS_API_KEY`         | uPayments API key from merchant dashboard                                                   |
| `UPAYMENTS_ENVIRONMENT`     | `production` for live, `sandbox` for testing                                                |
| `WHATSAPP_NOTIFY_NUMBER`    | Store owner phone number for order/contact notifications (Kuwait format)                    |
| `WHATSAPP_CALLMEBOT_APIKEY` | CallMeBot API key — see setup instructions below                                            |
| `ARMADA_API_KEY`            | Armada delivery API key (starts with `main_`)                                               |
| `ARMADA_API_SECRET`         | Armada delivery API secret (UUID format)                                                    |
| `ARMADA_WEBHOOK_URL`        | Armada webhook callback URL (`https://albaharperfumes.com/api/delivery/webhook`)            |
| `ARMADA_BRANCH_FAHAD`       | Armada branch ID for Fahad Al Ahmad location                                                |
| `ARMADA_BRANCH_QURAIN`      | Armada branch ID for Qurain location                                                        |
| `ARMADA_BRANCH_BNEID`       | Armada branch ID for Bneid Al Qar location                                                  |
| `SENTRY_DSN`                | Sentry DSN for error tracking                                                               |

---

## Database

SQLite database stored at `data/store.db` (gitignored).

**Migrations** run automatically on every server startup — no CLI command needed. The `_migrations` table tracks applied migrations and ensures idempotency.

**Seed data** runs automatically on first startup when the database is empty. It creates the admin user and populates initial product catalog.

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
3. For sandbox testing use API key `jtest123`
4. Test cards: KNET `8888880000000001`, Mastercard `5123450000000008` (expiry `01/39` = approved, `05/39` = declined)

### Armada Delivery

1. Create an account at [business.armadadelivery.com](https://business.armadadelivery.com)
2. Go to Automated Ordering → API Keys
3. Copy the `main_...` API key and UUID secret
4. Find branch IDs under Branches section
5. After deployment, paste `https://albaharperfumes.com/api/delivery/webhook` into the webhook URL field and enable all 5 events (Accepted, En_route, Completed, Failed, Canceled)
6. Top up the Armada wallet before going live — delivery fees are charged per completed delivery

### CallMeBot (WhatsApp notifications)

1. Save `+** *** ** ** **` as a contact on the store owner's WhatsApp
2. Send the message: `I allow callmebot to send me messages`
3. You will receive an API key within 2 minutes
4. Set `WHATSAPP_NOTIFY_NUMBER` to the store owner's number (country code + number, no `+` or spaces)
5. Set `WHATSAPP_CALLMEBOT_APIKEY` to the received key

### Sentry (error tracking)

1. Create a project at [sentry.io](https://sentry.io) (free tier: 5,000 events/month)
2. Copy the DSN and set as `SENTRY_DSN` in `.env`

---

## Production Deployment

The app runs as a single Docker container behind Nginx with Cloudflare in front.

**Requirements:**

- Ubuntu 24.04 VPS (minimum 2GB RAM, 20GB storage)
- Docker + Docker Compose installed
- Nginx installed
- Cloudflare account with domain connected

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
git pull origin main
docker compose up -d --build
```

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
| `main` | Production — auto-deployed to VPS                                |
| `dev`  | Development / staging — test changes here before merging to main |

Workflow: feature branch → merge to `dev` → test → merge `dev` into `main` → deploy.

---

## API Overview

All API responses follow this shape:

- Success: `{ "ok": true, "data": ... }`
- Error: `{ "ok": false, "error": "..." }`

| Method | Path                     | Auth     | Description                        |
| ------ | ------------------------ | -------- | ---------------------------------- |
| GET    | `/api/health`            | None     | Health check                       |
| POST   | `/api/auth/signup`       | None     | Register customer                  |
| POST   | `/api/auth/login`        | None     | Login                              |
| GET    | `/api/products`          | None     | List products (paginated, max 100) |
| GET    | `/api/products/:id`      | None     | Single product                     |
| GET    | `/api/categories`        | None     | List categories                    |
| POST   | `/api/checkout`          | Customer | Create order + payment URL         |
| GET    | `/api/payment/return`    | None     | uPayments redirect handler         |
| POST   | `/api/payment/webhook`   | None     | uPayments webhook                  |
| POST   | `/api/payment/refund`    | Admin    | Refund an order                    |
| POST   | `/api/delivery/dispatch` | Admin    | Dispatch Armada delivery           |
| POST   | `/api/delivery/webhook`  | None     | Armada webhook                     |
| POST   | `/api/contact`           | None     | Contact form submission            |
| GET    | `/sitemap.xml`           | None     | XML sitemap                        |
| GET    | `/api/admin/*`           | Admin    | Admin management routes            |

---

## Localisation

The app supports Arabic and English with full RTL layout for Arabic.

Translation files are in `client/src/locales/`:

- `ar/messages.po` — Arabic translations
- `en/messages.po` — English translations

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

---

## Pre-Launch Checklist

- [ ] `TOKEN_SECRET` set to a strong random value (`openssl rand -hex 32`)
- [ ] `UPAYMENTS_API_KEY` set to production key
- [ ] `UPAYMENTS_ENVIRONMENT=production`
- [ ] `SERVER_URL=https://albaharperfumes.com`
- [ ] `ALLOWED_ORIGIN=https://albaharperfumes.com`
- [ ] `ADMIN_PASSWORD` set to a strong password
- [ ] Armada Test mode flipped OFF in dashboard
- [ ] Armada wallet topped up
- [ ] Armada webhook URL registered in dashboard
- [ ] DNS propagated and confirmed on dnschecker.org
- [ ] SSL certificate active (Cloudflare Origin Certificate)
- [ ] `curl https://albaharperfumes.com/api/health` returns `{"ok":true}`
- [ ] Payment flow tested from Kuwait IP with real KNET card
- [ ] Delivery dispatch tested from admin panel
- [ ] WhatsApp notifications confirmed working
- [ ] Sentry receiving events

---

## License

Private — all rights reserved. Built under contract for Al Bahar Perfumes, Kuwait.  
Developer: MHD Tarek Tawila  
Contract date: May 25, 2026
