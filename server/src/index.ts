import './env.js'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdirSync, existsSync, readFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
import * as Sentry from '@sentry/node'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import morgan from 'morgan'
import rateLimit from 'express-rate-limit'
import { initializeDb, closeDb, getDb } from '../db/index.js'
import { seedDatabase } from '../db/seed.js'
import { initEsIndex, bulkIndexAll } from '../lib/elasticsearch.js'
import { sessionMiddleware } from '../middleware/session.js'
import { requireAdmin } from '../middleware/auth.js'
import productRoutes from '../routes/products.js'
import searchRoutes from '../routes/search.js'
import categoryRoutes from '../routes/categories.js'
import authRoutes from '../routes/auth.js'
import orderRoutes from '../routes/orders.js'
import addressRoutes from '../routes/addresses.js'
import reviewRoutes from '../routes/reviews.js'
import couponRoutes from '../routes/coupons.js'
import adminUploadRoutes from '../routes/admin/upload.js'
import adminStatsRoutes from '../routes/admin/stats.js'
import adminProductRoutes from '../routes/admin/products.js'
import adminOrderRoutes from '../routes/admin/orders.js'
import adminCouponRoutes from '../routes/admin/coupons.js'
import adminCategoryRoutes from '../routes/admin/categories.js'
import adminUserRoutes from '../routes/admin/users.js'
import adminReviewRoutes from '../routes/admin/reviews.js'
import adminInstagramRoutes from '../routes/admin/instagram.js'
import adminBlogRoutes from '../routes/admin/blog.js'
import paymentCheckoutRoutes from '../routes/payments/checkout.js'
import paymentCallbackRoutes from '../routes/payments/callbacks.js'
import paymentWebhookRoutes from '../routes/payments/webhook.js'
import paymentRefundRoutes from '../routes/payments/refund.js'
import instagramRoutes from '../routes/instagram.js'
import contactRoutes from '../routes/contact.js'
import deliveryRoutes from '../routes/delivery.js'
import placesRoutes from '../routes/places.js'
import blogRoutes from '../routes/blog.js'
import sitemapRoutes from '../routes/sitemap.js'
import { checkWhatsAppConfig } from '../lib/whatsapp.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const app = express()
app.set('trust proxy', 1)
const PORT = process.env.PORT || 3001
const isProduction = process.env.NODE_ENV === 'production'

const REQUIRED_VARS: string[] = []

const WEAK_SECRETS = ['your-token-secret-here', 'change-me-in-production', 'generate-a-random-32-byte-hex-string']

if (isProduction) {
  if (!process.env.TOKEN_SECRET || WEAK_SECRETS.includes(process.env.TOKEN_SECRET)) {
    REQUIRED_VARS.push('TOKEN_SECRET (must be a real random value, not a placeholder)')
  }
  if (!process.env.UPAYMENTS_API_KEY) REQUIRED_VARS.push('UPAYMENTS_API_KEY')
  if (!process.env.ALLOWED_ORIGIN) REQUIRED_VARS.push('ALLOWED_ORIGIN')
  if (!process.env.SERVER_URL?.startsWith('https://albaharperfumes')) {
    REQUIRED_VARS.push('SERVER_URL (must start with https://albaharperfumes)')
  }
} else {
  if (!process.env.UPAYMENTS_API_KEY) {
    console.warn('⚠️  UPAYMENTS_API_KEY not set. Payment creation will fail.')
  }
  if (!process.env.UPAYMENTS_SECRET) {
    console.warn('⚠️  UPAYMENTS_SECRET not set. Webhook verification may fail.')
  }
  if (!process.env.ARMADA_API_KEY || !process.env.ARMADA_API_SECRET) {
    console.warn('⚠️  ARMADA_API_KEY/SECRET not set. Delivery dispatch will be skipped.')
  }
}

if (REQUIRED_VARS.length > 0) {
  console.error(`FATAL: Missing required environment variables:\n  - ${REQUIRED_VARS.join('\n  - ')}`)
  process.exit(1)
}

if (!process.env.TOKEN_SECRET) {
  console.warn('⚠️  TOKEN_SECRET not set. Generated random dev secret (not suitable for production).')
}

// Surface WhatsApp misconfiguration at boot time (visible in `docker compose
// logs`) instead of only discovering it when a real customer order fails to
// send a confirmation with no trace anywhere.
checkWhatsAppConfig()

app.use(helmet({
  crossOriginResourcePolicy: { policy: 'same-origin' },
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'sha256-zxnOOql8t5bMCqko8Il2k1/g3RT9YnnyANUYmkWkJI0='"],
      styleSrc: ["'self'", 'https://fonts.googleapis.com'],
      styleSrcElem: ["'self'", 'https://fonts.googleapis.com'],
      styleSrcAttr: ["'unsafe-inline'"],
      connectSrc: ["'self'", 'https://*.ingest.de.sentry.io', 'https://o4511541110833152.ingest.de.sentry.io'],
      imgSrc: ["'self'", 'data:'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
    },
  },
}))
app.use((_req, res, next) => {
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), interest-cohort=()')
  next()
})
app.use(morgan(isProduction ? 'combined' : 'dev'))
app.use(cors({
  origin: process.env.ALLOWED_ORIGIN || process.env.SERVER_URL || 'http://localhost:5173',
  credentials: true,
}))
app.use(express.json({
  limit: '1mb',
  verify: (req: express.Request, _res: express.Response, buf: Buffer) => {
    ;(req as express.Request & { rawBody?: Buffer }).rawBody = buf
  },
}))
app.use(sessionMiddleware)

const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.path.startsWith('/api/auth/') || req.path.startsWith('/api/admin/') || req.path.startsWith('/api/health'),
})
app.use('/api/', limiter)

const authLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
})
app.use('/api/auth/', authLimiter)

const adminLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
})
app.use('/api/admin/', adminLimiter)

try {
  initializeDb()
  seedDatabase()

  // Prerender SEO HTML pages from the database
  if (isProduction) {
    const prerenderScript = join(__dirname, '..', '..', 'prerender.mjs')
    const prerenderClientDist = join(__dirname, '..', '..', 'client', 'dist')
    if (existsSync(prerenderScript)) {
      try {
        execSync(`node "${prerenderScript}"`, {
          stdio: 'inherit',
          timeout: 30000,
          env: {
            ...process.env,
            PRERENDER_CLIENT_DIST: prerenderClientDist,
          },
        })
      } catch (e) {
        console.error('Prerender failed (non-fatal):', (e as Error).message)
      }
    }
  }
} catch (e) {
  console.error('FATAL: Database initialization failed:', e)
  process.exit(1)
}

void initEsIndex().then(() => bulkIndexAll())

const dataImgsDir = join(__dirname, '..', '..', 'data', 'imgs')
try {
  mkdirSync(dataImgsDir, { recursive: true })
} catch (e) {
  console.error('FATAL: Cannot create data/imgs directory:', e)
  process.exit(1)
}
import sharp from 'sharp'
app.get('/imgs/:name.webp', async (req, res) => {
  const base = String(req.params.name)
  for (const ext of ['.webp', '.jpg', '.jpeg', '.png']) {
    const origPath = join(dataImgsDir, base + ext)
    if (!existsSync(origPath)) continue
    if (ext === '.webp') {
      res.sendFile(origPath)
      return
    }
    const etag = `W/"wp-${base}-${req.query.w || '0'}"`
    if (req.headers['if-none-match'] === etag) { res.status(304).end(); return }
    try {
      const w = parseInt(req.query.w as string) || 0
      const pipeline = sharp(origPath).webp({ quality: 80 })
      if (w > 0) pipeline.resize(w)
      res.setHeader('Content-Type', 'image/webp')
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
      res.setHeader('ETag', etag)
      pipeline.on('error', () => { if (!res.headersSent) res.status(500).end() })
      pipeline.pipe(res)
      return
    } catch { break }
  }
  res.status(404).end()
})

app.use('/imgs', express.static(dataImgsDir))

app.get('/robots.txt', (_req, res) => {
  res.type('text/plain')
  res.send(`User-agent: *
Allow: /
Disallow: /api/
Disallow: /admin

User-agent: Google-Extended
Allow: /

User-agent: GPTBot
Allow: /

User-agent: ChatGPT-User
Allow: /

User-agent: ClaudeBot
Allow: /

User-agent: CCBot
Allow: /

User-agent: PerplexityBot
Allow: /

User-agent: Applebot-Extended
Allow: /

Sitemap: ${SITE_URL}/sitemap.xml
`)
})

const publicDir = join(__dirname, '..', 'public')
try {
  mkdirSync(publicDir, { recursive: true })
} catch (e) {
  console.error('FATAL: Cannot create server/public directory:', e)
  process.exit(1)
}
app.use(express.static(publicDir))

app.use('/sitemap.xml', sitemapRoutes)

app.get('/api/health', (_req, res) => {
  res.json({ ok: true })
})

app.use('/api/products', productRoutes)
app.use('/api', searchRoutes)
app.use('/api/categories', categoryRoutes)
app.use('/api/auth', authRoutes)
app.use('/api/orders', orderRoutes)
app.use('/api/addresses', addressRoutes)
app.use('/api/reviews', reviewRoutes)
app.use('/api/admin', requireAdmin, adminUploadRoutes)
app.use('/api/admin', requireAdmin, adminStatsRoutes)
app.use('/api/admin', requireAdmin, adminProductRoutes)
app.use('/api/admin', requireAdmin, adminOrderRoutes)
app.use('/api/admin', requireAdmin, adminCouponRoutes)
app.use('/api/admin', requireAdmin, adminCategoryRoutes)
app.use('/api/admin', requireAdmin, adminUserRoutes)
app.use('/api/admin', requireAdmin, adminReviewRoutes)
app.use('/api/admin', requireAdmin, adminInstagramRoutes)
app.use('/api/admin', requireAdmin, adminBlogRoutes)
app.use('/api/coupons', couponRoutes)
app.use('/api', paymentCheckoutRoutes)
app.use('/api', paymentCallbackRoutes)
app.use('/api', paymentWebhookRoutes)
app.use('/api', paymentRefundRoutes)
app.use('/api/instagram', instagramRoutes)
app.use('/api', contactRoutes)
app.use('/api', deliveryRoutes)
app.use('/api', placesRoutes)
app.use('/api', blogRoutes)

const BOT_RE = /googlebot|twitterbot|facebookexternalhit|telegrambot|whatsapp|linkedinbot|slackbot|discordbot|pinterest|GPTBot|ClaudeBot|Google-Extended|ChatGPT-User|PerplexityBot|CCBot|Applebot|duckduckbot|yandex|baidu/i
const SITE_URL = process.env.SERVER_URL || 'https://albaharperfumes.com'

const botCache = new Map<string, { html: string; ts: number }>()
const BOT_CACHE_TTL = 300_000
const botRequestCount = new Map<string, { count: number; reset: number }>()
const BOT_MAX_RPM = 120

setInterval(() => {
  const cutoff = Date.now() - BOT_CACHE_TTL
  for (const [k, v] of botCache) if (v.ts < cutoff) botCache.delete(k)
  const ipCutoff = Date.now() - 120_000
  for (const [k, v] of botRequestCount) if (v.reset < ipCutoff) botRequestCount.delete(k)
}, 60_000).unref()

function botSocialPreview(req: express.Request, res: express.Response, next: express.NextFunction) {
  if (!BOT_RE.test(req.headers['user-agent'] || '')) return next()
  const match = req.path.match(/^\/products\/(.+)$/)
  if (!match) return next()

  const slug = match[1]
  const ip = req.ip || req.socket.remoteAddress || 'unknown'
  const now = Date.now()
  const entry = botRequestCount.get(ip)
  if (entry) {
    if (now - entry.reset > 60_000) { entry.count = 0; entry.reset = now }
    else if (entry.count >= BOT_MAX_RPM) { res.status(429).end(); return }
    entry.count++
  } else {
    if (botRequestCount.size >= 10_000) return next()
    botRequestCount.set(ip, { count: 1, reset: now })
  }

  const cached = botCache.get(slug)
  if (cached && now - cached.ts < BOT_CACHE_TTL) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.send(cached.html)
    return
  }

  try {
    const db = getDb()
    const product = db.prepare(
      'SELECT name_ar, name_en, description_ar, description_en, images FROM products WHERE slug = ?'
    ).get(slug) as Record<string, unknown> | undefined
    if (!product) return next()
    let ogImage = ''
    const images = product.images as string | null
    if (images) {
      try {
        const parsed = JSON.parse(images) as string[]
        if (parsed.length > 0) ogImage = `${SITE_URL}/imgs/${parsed[0]}`
      } catch {  }
    }
    const nameAr = (product.name_ar as string) || ''
    const nameEn = (product.name_en as string) || ''
    const descAr = ((product.description_ar as string) || '').slice(0, 200)
    const descEn = ((product.description_en as string) || '').slice(0, 200)
    const uaLocale = (req.headers['user-agent'] || '').includes('ar') ? 'ar' : 'en'
    const name = uaLocale === 'ar' && nameAr ? nameAr : nameEn
    const desc = uaLocale === 'ar' && descAr ? descAr : descEn
    const title = `${name} — Al Bahar Perfumes`
    const html = `<!doctype html><html><head><meta charset="UTF-8"><title>${escapeHtml(title)}</title><meta name="description" content="${escapeHtml(desc)}"><meta property="og:title" content="${escapeHtml(title)}"><meta property="og:description" content="${escapeHtml(desc)}">${ogImage ? `<meta property="og:image" content="${escapeHtml(ogImage)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${escapeHtml(ogImage)}">` : ''}<meta property="og:type" content="product"><meta property="og:url" content="${SITE_URL}/products/${escapeHtml(slug)}"><meta property="og:site_name" content="Al Bahar Perfumes"><link rel="canonical" href="${SITE_URL}/products/${escapeHtml(slug)}"><meta name="robots" content="index,follow"></head><body><h1>${escapeHtml(name)}</h1><p>${escapeHtml(desc)}</p></body></html>`
    botCache.set(slug, { html, ts: now })
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.send(html)
  } catch { next() }
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

if (isProduction) {
  const clientDist = join(__dirname, '..', '..', 'client', 'dist')
  const prerenderDir = join(clientDist, '__prerender')

  // Serve prerendered SEO HTML for known routes, falling back to SPA
  const manifestPath = join(prerenderDir, 'manifest.json')
  let prerenderRoutes: Set<string> = new Set()
  let prerenderSlugs: { products: Set<string>; blog: Set<string> } = { products: new Set(), blog: new Set() }
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'))
    manifest.routes?.forEach((r: string) => prerenderRoutes.add(r))
    manifest.products?.forEach((r: string) => prerenderSlugs.products.add(r.replace('/products/', '')))
    manifest.blog?.forEach((r: string) => prerenderSlugs.blog.add(r.replace('/blog/', '')))
  } catch { /* manifest not found, skip prerender */ }

  app.use(botSocialPreview)

  app.get('/{*path}', (req, res, next) => {
    const p = req.path
    if (p.startsWith('/api/') || p.startsWith('/assets/') || p.startsWith('/imgs/') || p.startsWith('/instagram/')) {
      return next()
    }

    let route: string | null = null
    if (p === '/') route = 'index'
    else if (prerenderRoutes.has(p)) route = p.replace(/^\//, '').replace(/\//g, '-')
    else if (p.startsWith('/products/')) {
      const slug = p.replace('/products/', '')
      if (prerenderSlugs.products.has(slug)) route = `products-${slug}`
    }
    else if (p.startsWith('/blog/')) {
      const slug = p.replace('/blog/', '')
      if (prerenderSlugs.blog.has(slug)) route = `blog-${slug}`
    }

    if (route) {
      const lang = (req.query.lang === 'en' || req.query.lang === 'ar') ? req.query.lang : 'ar'
      const file = join(prerenderDir, String(lang), `${route}.html`)
      if (existsSync(file)) {
        res.sendFile(file)
        return
      }
    }

    if (p.startsWith('/cart') || p.startsWith('/checkout') || p.startsWith('/login') || p.startsWith('/signup') || p.startsWith('/profile') || p.startsWith('/payment') || p.startsWith('/admin') || p.startsWith('/forgot-password') || p.startsWith('/complaints') || p.startsWith('/nda-request')) {
      return res.sendFile(join(clientDist, 'index.html'))
    }

    // Unknown path — let SPA handle it (404 handled by react-router)
    res.sendFile(join(clientDist, 'index.html'))
  })

  app.use(express.static(clientDist))
  app.all('/api/{*path}', (_req, res) => {
    res.status(404).json({ ok: false, error: 'API route not found' })
  })
}

Sentry.setupExpressErrorHandler(app)

app.use((_err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  res.status(500).json({ ok: false, error: 'Internal server error' })
})

const server = app.listen(PORT, () => {
  console.log(`Server running on port ${PORT} (${isProduction ? 'production' : 'development'})`)
})

function gracefulShutdown() {
  console.log('Shutting down gracefully...')
  server.close(() => {
    closeDb()
    process.exit(0)
  })
  setTimeout(() => {
    console.error('Forced shutdown after timeout')
    closeDb()
    process.exit(1)
  }, 10000)
}

process.on('SIGTERM', gracefulShutdown)

process.on('SIGINT', gracefulShutdown)

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled Promise rejection:', reason)
  closeDb()
  process.exit(1)
})

process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err)
  closeDb()
  process.exit(1)
})
