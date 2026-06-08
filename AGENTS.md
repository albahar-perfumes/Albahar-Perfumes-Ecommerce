# AGENTS.md — albaharperfumes

## Behavior (Karpathy Principles)

**Think Before Coding** — State assumptions explicitly. If uncertain, ask. Present multiple interpretations instead of picking silently. Push back if a simpler approach exists. Stop and name what's confusing before proceeding.

**Simplicity First** — Minimum code that solves the problem. No features beyond what was asked. No abstractions for single-use code. No speculative "flexibility." If 200 lines could be 50, rewrite. Would a senior engineer call this overcomplicated?

**Surgical Changes** — Touch only what you must. Don't "improve" adjacent code, comments, or formatting. Match existing style. If you notice unrelated dead code, mention it — don't delete it. Clean up orphans your own changes create.

**Goal-Driven Execution** — Transform tasks into verifiable goals. For multi-step tasks, state a plan:
```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
```

**Tradeoff:** These bias toward caution over speed. For trivial tasks, use judgment.

---

Migrating from Shopify to custom stack. Arabic + English, RTL-first.

## Stack

- **Frontend**: Vite + React 19 + TypeScript 5.8
- **Styling**: TailwindCSS v4 (RTL via `rtl:` / `ltr:` prefixes)
- **Localization**: LinguiJS v6 (ICU messages, CLI extraction, AR/EN catalogs in .po format, compiled to .mjs)
- **Backend**: Node.js + Express 5 + `better-sqlite3` (SQLite FTS5 for search)
- **Payments**: uPayments Kuwait (KNET, Visa, MC, Apple Pay)
- **Infra**: VPS (TBD) + Cloudflare CDN

## Project structure

```
albaharperfumes/
├── client/                     # Vite React SPA
│   ├── src/
│   │   ├── components/
│   │   ├── contexts/           # React Context providers
│   │   ├── hooks/              # useLocalStorage, custom hooks
│   │   ├── pages/
│   │   ├── pages/admin/        # Admin dashboard pages
│   │   ├── lib/                # API client, shared utils, config, types
│   │   ├── i18n/               # LinguiJS catalogs (ar/, en/ in .po format)
│   │   ├── i18n/ar/messages.po
│   │   ├── i18n/en/messages.po
│   │   ├── tests/              # Vitest tests
│   │   ├── App.tsx
│   │   └── main.tsx            # Entry — sets up i18n + I18nProvider
│   ├── lingui.config.ts
│   ├── vite.config.ts          # React + TailwindCSS + LinguiVite plugins, Vitest config
│   └── package.json
├── server/                     # Express API
│   ├── src/
│   │   ├── index.ts            # Server entry — health check at /api/health
│   │   └── tests/              # node:test tests
│   ├── db/                     # SQLite schema, migrations, seeds
│   ├── routes/                 # API route handlers
│   ├── routes/admin/           # Split admin route handlers
│   ├── routes/payments/        # Split payment route handlers + core
│   ├── lib/                    # Shared utilities (token, createOrder, search, inventory, orders)
│   ├── middleware/             # Auth, session
│   └── package.json
├── data/
│   └── store.db                # SQLite database (auto-created, gitignored)
├── .env                        # API keys (DO NOT COMMIT)
├── .gitignore
├── .dockerignore
├── Dockerfile                  # Multi-stage production build
├── docker-compose.yml           # One-command deploy
├── package.json                # Root — convenience scripts with concurrently
├── TODO.md
└── AGENTS.md
```

## Commands

- `npm run dev` (root) — runs client + server in parallel via `concurrently`
- `npm run dev` (client/) — Vite dev server
- `npm run dev` (server/) — tsx watch on `server/src/index.ts`
- `npm run build` (client/) — `tsc -b && vite build`
- `npm run typecheck` (client/ or server/) — `tsc --noEmit`
- `npm run i18n:extract` (client/) — `lingui extract`
- `npm run i18n:compile` (client/) — `lingui compile`
- `npm run build` (server/) — `tsc`
- `docker compose up -d` — production build + deploy (requires Docker)
- `docker compose build` — rebuild without starting

## Conventions

- DRY: shared types go in `client/src/lib/types.ts`
- Context providers in `client/src/contexts/`, one file per domain (CartContext, AuthContext, etc.)
- UI strings use `i18n.t('...')` (LinguiJS) — `ar/messages.po` has Arabic translations. Extract/compile pipeline active.
- DB content (product names, descriptions, user names) uses `locale === 'ar' ? item.name_ar : item.name_en` — these are column selections, not translations. Not affected by i18n strategy.
- RTL-aware: use Tailwind `rtl:` / `ltr:` prefixes, not hardcoded margins
- API responses wrapped in `{ ok: boolean, data?: T, error?: string }`
- SQLite via `better-sqlite3` (synchronous, fast, no ORM for MVP)
- Admin routes behind auth middleware, `role: "admin"` check
- Coupon `used_count` increment inside DB transaction (race-condition-safe via `AND used_count < usage_limit`)

## Key constraints

- **Product metadata**: model SKU, name (ar/en), description (ar/en), price, images, category, tags, concentration, volume, stock — correctly from the start
- **Passwords**: bcrypt (or argon2), never stored in plaintext, never logged
- **uPayments**: sandbox first, test KNET cards before live
- **VPS first-timer**: user has no VPS experience; assist with SSH, firewall, Nginx reverse proxy, SSL certbot, PM2 process mgmt
- **Open source first**: prefer FOSS alternatives; warn before any non-open-source choice
- **Contract updates**: user may add detail to contract sections; keep AGENTS.md in sync

## Localization (LinguiJS)

- Default locale: `ar` (Arabic), fallback: `en`
- RTL: `dir="rtl"` on `<html>` when locale is `ar`
- Extract: `npm run i18n:extract` from client/
- Each product has `name_ar`, `name_en`, `description_ar`, `description_en` in DB

## Installed Skills

- **impeccable** (`.opencode/skills/impeccable/`) — Design skill with 27 commands (`/impeccable audit`, `/impeccable critique`, `/impeccable polish`, `/impeccable shape`, etc.). Auto-loaded via opencode skill scan. Use for any UI/UX design work: critique, audit, polish, distill, harden, adapt, animate, colorize, layout, typeset, etc. See `reference/` directory for per-command docs.

## Key decisions

- **Delivery fee**: `process.env.DELIVERY_FEE` (server, default `3`), `import.meta.env.VITE_DELIVERY_FEE` (client via `config.ts:DELIVERY_FEE`, default `3`). Both must stay in sync — set `DELIVERY_FEE=3` and `VITE_DELIVERY_FEE=3` in `.env`.
- **Admin seed password**: Read from `ADMIN_PASSWORD` env var, falls back to `'Me&You-78'` in dev. Never hardcode in source.
- **Coupon validation response**: Returns `{ ok: false, error: 'COUPON_...' }` for invalid coupons per consistent API envelope contract.
- **Graceful shutdown**: SIGTERM/SIGINT handlers close the SQLite database via `closeDb()`.
- **dotenv**: Server loads `.env` via `import 'dotenv/config'` at startup. No need for `--env-file` flag.
- **Admin i18n deferred**: Admin panel uses `locale === 'ar' ? ... : ...` ternaries but is English-first assumption (admin users are expected English-competent). Migrate to LinguiJS `t`/`Trans` during the main i18n pipeline migration.
- **i18n strategy decision**: Committed to LinguiJS. UI strings use `i18n.t()` with Arabic translations in `ar/messages.po`. DB bilingual content (product names, descriptions) uses `locale === 'ar' ? ... : ...` ternaries — these are column selections, not translations. Run `npm run i18n:extract` after adding new `i18n.t()` calls, then fill Arabic `msgstr` in `ar/messages.po`, then `npm run i18n:compile`.
- **`npm install` in Docker**: Uses `npm install` instead of `npm ci` to avoid lockfile requirement mismatch across environments. Lockfiles tracked but not required for build.
- **Rate limiters**: 60 req/min general, 10 req/min auth, 30 req/min admin — all via `express-rate-limit`. IP-based (trust proxy for production).
- **uPayments flow**: Non-Whitelabel (redirect to hosted page). `POST /api/payments/charge` creates order + calls uPayments API, returns redirect URL. Client redirects browser. Server-only return/cancel endpoints process the result then redirect client to `/payment/return`. Webhook at `POST /api/payments/notify`. Set `UPAYMENTS_API_KEY` in `.env`, `UPAYMENTS_ENVIRONMENT=sandbox` (optional: `production`), and `SERVER_URL` for callback URLs.
- **Origin column**: Added `origin TEXT` to products via migration `2025-01-04-add-origin` in `server/db/index.ts`. `Product` type in `client/src/lib/types.ts` has `origin: string | null`. Admin CRUD in `server/routes/admin/products.ts` supports `origin`. Origin badge (map pin icon + country name pill) renders above product title in `ProductPage.tsx`.

## Progress

### Done
- Full i18n audit completed across 19+ files
- Fixed `STATUS_LABELS` in `AdminOrders.tsx` — replaced runtime dynamic lookup with direct `i18n.t()` calls
- Wrapped hardcoded strings in `i18n.t()` in `AdminOrders.tsx`, added Arabic translations
- Ran `lingui extract` + `lingui compile` — cleaned obsolete entries, regenerated `.mjs` catalogs
- Fixed pre-existing build errors
- Added `useLingui()` to 19 components/pages
- Wrapped `ErrorBoundary` with locale-aware key
- Brand: `AlBahar Perfumes` via `ALBAHAR_BRAND` constant
- Repaired dark mode CSS issues, added cart animation, live cart count badge
- Updated `WhatsAppButton.tsx` hardcoded URL
- Restored dark mode (`ThemeContext.tsx`, `ThemeToggle.tsx`, `.dark` block, CSS variable overrides)
- Added social media icons, footer pages (Terms, Complaints, NDA), trust badges, share button, quantity selector, category nav, search bar, mobile hamburger menu, social proof badge
- Updated all 71 product `name_en` in `seed.ts` to full Shopify SEO titles (from `sku-english-titles.md` mapping)
- Added `origin` column migration (`2025-01-04-add-origin`) in `server/db/index.ts`
- Added `origin: string | null` to `Product` interface in `client/src/lib/types.ts`
- Added `origin` to `ProductSeed` interface and 49 products in `seed.ts`
- Added origin badge (pin icon + country pill) above product title in `ProductPage.tsx`
- Added `origin` support to admin product CRUD (`server/routes/admin/products.ts`)
- Server + client typecheck both pass clean (only 2 pre-existing test warnings)
- Instagram feed: `instagram_posts` table + migration, public/admin CRUD routes, admin panel (`AdminInstagram.tsx`), responsive `InstagramFeed.tsx` component on HomePage
- Scrapes Instagram post page via Googlebot UA for `og:description` (caption)
- Downloads thumbnail via `https://www.instagram.com/p/{postId}/media/?size=l` endpoint (works, 0 auth needed), saves locally to `server/public/instagram/`
- CDN URL `og:image` scraped as fallback if media endpoint fails
- Gradient Instagram icon fallback when no thumbnail
- Rolling queue: max 12 posts, dedup by URL, oldest trimmed
- Admin manual thumbnail override via PATCH endpoint (downloads pasted image URL)
- Caption + thumbnail fix: 100+ char captions truncated with ellipsis on hover overlay
- All typechecks pass (server: 2 pre-existing test warnings, client: zero)

### Key Decisions
- **Instagram thumbnail download**: `https://www.instagram.com/p/{postId}/media/?size=l` endpoint used for reliable zero-auth image download — works without cookies or access tokens. Instagram CDN `og:image` URL saved as fallback but CDN blocks all external requests (403).
- **Instagram image serving**: Downloaded thumbnails stored in `server/public/instagram/` as local `.jpg`, served via Express static — avoids CDN CORS/timeout issues entirely.
- **Instagram feed limit**: Rolling queue of max 12 posts, new URLs added to top, duplicates moved to top, oldest trimmed. Admin fetches via button in admin panel.
- **Origin data stored in DB column** (`products.origin`), not in translations — uses `locale === 'ar' ? ... : ...` when display is needed
- **Origin badge rendered as subtle pill** with map pin SVG + country name, only when `product.origin` is set
- **`ProductSeed.origin` made optional** (`origin?: string`) since not all products have a country of origin (musk oils, perfumes)
- **Migration placed after all existing migrations** in chronological order
- **Armada delivery ID**: The `POST /v2/deliveries` create response does NOT include the 24-hex `id` field — only `code` (10-char string), `status`, `delivery_fee`, `logistics.tracking_url`, etc. The `code` works for `GET /v2/deliveries/{code}` but NOT for cancel/retry. Cancel/retry endpoints REQUIRE the 24-hex `id`, which is ONLY available via webhook payload (`body.id`). **Workaround**: Store `code` as `delivery_id` initially; when the first webhook arrives (matched by `reference` = `ALB-{orderId}`), upgrade `delivery_id` to the 24-hex `id` so subsequent cancel/retry calls work. Implemented in `server/routes/delivery.ts:194-203`.
- **Armada field mapping**: The REST API uses snake_case (`delivery_fee`, `logistics.tracking_url`). Webhook payloads use camelCase (`deliveryFee`, `trackingLink`). `server/lib/armada.ts:139-146` maps the snake_case REST response to the `ArmadaDelivery` interface.
- **Armada test mode**: Key flagged as Test mode auto-simulates the full lifecycle in ~30s: pending → dispatched → accepted → en_route → completed. No real driver dispatched, no wallet charge. Orders appear with "Test" badge in the dashboard.
- **Armada branch**: Test branch `AlBahar Perfumes Test` (ID: `6a26be83400f7d0047ffabc1`) created on the new API key. Only one branch exists — all 3 branch keys (fahad/qurain/bneid) point to it for now. User should register real branches via `business.armadadelivery.com` and update `.env`.

## Relevant Files
- `client/src/lib/types.ts`: `Product` — `origin: string | null`
- `client/src/pages/ProductPage.tsx`: origin badge above `<h1>`
- `server/db/index.ts`: migration `2025-01-04-add-origin`
- `server/db/seed.ts`: `ProductSeed` interface + 49 products with origin values
- `server/routes/admin/products.ts`: origin in create + update fields
- `sku-english-titles.md`: SKU-to-Shopify-URL-title mapping for all 71 products
- `server/lib/armada.ts`: Armada API wrapper (HMAC signing, crate/cancel/retry/get)
- `server/routes/delivery.ts`: Delivery dispatch/cancel/retry/webhook routes
