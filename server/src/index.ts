import './env.js'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdirSync, existsSync, readFileSync, statSync } from 'node:fs'
import { execSync } from 'node:child_process'
import * as Sentry from '@sentry/node'
import express from 'express'
import compression from 'compression'
import cors from 'cors'
import helmet from 'helmet'
import morgan from 'morgan'
import rateLimit from 'express-rate-limit'
import { initializeDb, closeDb } from '../db/index.js'
import { embedProduct, refreshProductMetadata } from '../lib/productMetadata.js'
import { seedDatabase } from '../db/seed.js'
import { startAbandonedOrderCleanup } from '../lib/abandonedOrders.js'
import { correlationMiddleware } from '../lib/logger.js'
import { initEsIndex, bulkIndexAll } from '../lib/elasticsearch.js'
import { sessionMiddleware } from '../middleware/session.js'
import { seoRedirects } from '../middleware/seo.js'
import { mountAdminRoutes } from '../routes/admin/index.js'
import { settings } from '../routes/settings.js'
import { menu } from '../routes/menu.js'
import { documents } from '../routes/documents.js'
import { homepage, homepageWithPoster, campaignPages } from '../routes/homepage.js'
import productRoutes from '../routes/products.js'
import searchRoutes from '../routes/search.js'
import categoryRoutes from '../routes/categories.js'
import authRoutes from '../routes/auth.js'
import wishlistRoutes from '../routes/wishlist.js'
import orderRoutes from '../routes/orders.js'
import addressRoutes from '../routes/addresses.js'
import reviewRoutes from '../routes/reviews.js'
import couponRoutes from '../routes/coupons.js'
import paymentCheckoutRoutes from '../routes/payments/checkout.js'
import paymentCallbackRoutes from '../routes/payments/callbacks.js'
import paymentWebhookRoutes from '../routes/payments/webhook.js'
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
    console.warn('⚠️  UPAYMENTS_SECRET not set. API requests are unsigned; uPayments rejects them from 2027-01-01.')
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

checkWhatsAppConfig()

// https://business-api.tiktok.com/portal/docs/work-with-csp/v1.3
const tiktok = ['https://analytics.tiktok.com', 'https://analytics-ipv6.tiktokw.us', 'https://ads.tiktok.com']
const googleScripts = ['https://www.googletagmanager.com', 'https://www.googleadservices.com', 'https://www.google.com']
const googleReports = [...googleScripts, 'https://googleads.g.doubleclick.net', 'https://pagead2.googlesyndication.com', 'https://www.google.com.kw']

app.use(helmet({
  crossOriginResourcePolicy: { policy: 'same-origin' },
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", ...googleScripts, ...tiktok, 'https://*.clarity.ms'],
      scriptSrcElem: ["'self'", "'unsafe-inline'", ...googleScripts, ...tiktok, 'https://*.clarity.ms', 'https://connect.facebook.net'],
      styleSrc: ["'self'"],
      styleSrcElem: ["'self'"],
      styleSrcAttr: ["'unsafe-inline'"],
      connectSrc: ["'self'", 'https://*.ingest.de.sentry.io', 'https://o4511541110833152.ingest.de.sentry.io', 'https://www.google-analytics.com', 'https://*.google-analytics.com', 'https://*.clarity.ms', 'https://ad.doubleclick.net', ...googleReports, ...tiktok, 'https://www.facebook.com', 'https://connect.facebook.net'],
      imgSrc: ["'self'", 'data:', 'https://www.google-analytics.com', ...googleReports, ...tiktok, 'https://www.facebook.com'],
      fontSrc: ["'self'"],
      mediaSrc: ["'self'"],
      baseUri: ["'self'"],
      formAction: ["'self'", 'https://www.facebook.com'],
      frameAncestors: ["'none'"],
      frameSrc: ['https://www.facebook.com', 'https://bid.g.doubleclick.net', 'https://www.googletagmanager.com'],
    },
  },
}))
app.use((_req, res, next) => {
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), interest-cohort=()')
  next()
})
morgan.token('redacted-url', (req) => {
  const u = req.url || ''
  return u.replace(/([?&]sig=)[^&\s]*/g, '$1REDACTED').replace(/([?&]token=)[^&\s]*/g, '$1REDACTED')
})
app.use(morgan(isProduction
  ? ':remote-addr - :remote-user [:date[clf]] ":method :redacted-url HTTP/:http-version" :status :res[content-length] ":referrer" ":user-agent"'
  : 'dev'))
app.use(correlationMiddleware)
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
app.use(['/assets', '/products', '/api/products', '/api/categories'], compression())
app.use(sessionMiddleware)
app.use(seoRedirects)

const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.path.startsWith('/api/auth/') || req.path.startsWith('/api/admin/') || req.path.startsWith('/api/health'),
})
app.use('/api/', limiter)

const checkoutLimiter = rateLimit({ windowMs: 60_000, max: 5, standardHeaders: true, legacyHeaders: false, message: { ok: false, error: 'Too many checkout attempts. Please wait.' } })
app.use('/api/checkout', checkoutLimiter)

const couponLimiter = rateLimit({ windowMs: 60_000, max: 10, standardHeaders: true, legacyHeaders: false, message: { ok: false, error: 'Too many coupon attempts.' } })
app.use('/api/coupons/validate', couponLimiter)

const contactLimiter = rateLimit({ windowMs: 15 * 60_000, max: 3, standardHeaders: true, legacyHeaders: false, message: { ok: false, error: 'Too many messages sent. Please wait.' } })
app.use('/api/contact', contactLimiter)

const webhookLimiter = rateLimit({ windowMs: 60_000, max: 60, standardHeaders: true, legacyHeaders: false, message: { ok: false, error: 'Too many requests' } })
app.use('/api/payment/webhook', webhookLimiter)
app.use('/api/delivery/webhook', webhookLimiter)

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
// Shared branch phones must not keep staff or customer data on disk after logout.
app.use(['/api/admin', '/api/auth'], (_req, res, next) => {
  res.set('Cache-Control', 'private, no-store')
  next()
})

try {
  initializeDb()
  seedDatabase()
  startAbandonedOrderCleanup()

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
  // Older catalogue records use the English suffix for the same bakhoor photos.
  const bases = base.endsWith('-incense') ? [base, base.replace(/-incense$/, '-bakhoor')] : [base]
  const origPath = bases.flatMap(name => ['.webp', '.jpg', '.jpeg', '.png'].map(ext => join(dataImgsDir, name + ext))).find(path => existsSync(path))
  if (origPath) {
    const width = Number(req.query.w)
    const w = Number.isSafeInteger(width) && width > 0 && width <= 4096 ? width : 0
    const etag = `W/"wp-${encodeURIComponent(base)}-${w}-${statSync(origPath).mtimeMs}"`
    if (req.headers['if-none-match'] === etag) { res.status(304).end(); return }
    try {
      const image = sharp(origPath)
      // Some imported photos have a .webp name but JPEG or PNG contents.
      const metadata = await image.metadata()
      res.setHeader('Cache-Control', 'public, max-age=86400')
      res.setHeader('ETag', etag)
      if (metadata.format === 'webp' && (!w || (metadata.width ?? 0) <= w)) {
        res.sendFile(origPath)
        return
      }
      if (w) image.resize({ width: w, withoutEnlargement: true })
      res.setHeader('Content-Type', 'image/webp')
      image.on('error', () => { if (!res.headersSent) res.status(500).end(); else res.destroy() })
      image.webp({ quality: 80 }).pipe(res)
      return
    } catch { /* Fall through to the missing-image response. */ }
  }
  res.status(404).end()
})

app.use('/imgs', express.static(dataImgsDir))

// Instagram images uploaded in the admin live in data/instagram so they survive
// a rebuild. Unmatched files fall through to the bundled server/public/instagram.
const dataInstagramDir = resolve(process.env.INSTAGRAM_DIR || join(__dirname, '..', '..', 'data', 'instagram'))
app.use('/instagram', express.static(dataInstagramDir))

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

app.use('/', sitemapRoutes)
app.use('/', documents)

app.get('/api/health', (_req, res) => {
  res.json({ ok: true })
})

app.use('/api/products', productRoutes)
app.use('/api', searchRoutes)
app.use('/api/categories', categoryRoutes)
app.use('/api/auth', authRoutes)
app.use('/api/wishlist', wishlistRoutes)
app.use('/api/orders', orderRoutes)
app.use('/api/addresses', addressRoutes)
app.use('/api/reviews', reviewRoutes)
mountAdminRoutes(app)
app.use('/api', settings)
app.use('/api', menu)
app.use('/api', homepage)
app.use('/api/coupons', couponRoutes)
app.use('/api', paymentCheckoutRoutes)
app.use('/api', paymentCallbackRoutes)
app.use('/api', paymentWebhookRoutes)
app.use('/api/instagram', instagramRoutes)
app.use('/api', contactRoutes)
app.use('/api', deliveryRoutes)
app.use('/api', placesRoutes)
app.use('/api', blogRoutes)

const SITE_URL = process.env.SERVER_URL || 'https://albaharperfumes.com'

if (isProduction) {
  const clientDist = join(__dirname, '..', '..', 'client', 'dist')
  const prerenderDir = join(clientDist, '__prerender')

  // Missing campaign media must not return the HTML application shell.
  app.use('/g1', express.static(join(clientDist, 'g1')), (_req, res) => res.sendStatus(404))

  // The catch-all route below would answer these with the HTML application shell.
  app.use('/admin-app', express.static(join(clientDist, 'admin-app'), { redirect: false }), (_req, res) => res.sendStatus(404))
  app.get('/admin-sw.js', express.static(clientDist), (_req, res) => res.sendStatus(404))

  const manifestPath = join(prerenderDir, 'manifest.json')
  const prerenderRoutes: Set<string> = new Set()
  const prerenderSlugs: { products: Set<string>; blog: Set<string> } = { products: new Set(), blog: new Set() }
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'))
    manifest.routes?.forEach((r: string) => prerenderRoutes.add(r))
    manifest.products?.forEach((r: string) => prerenderSlugs.products.add(r.replace('/products/', '')))
    manifest.blog?.forEach((r: string) => prerenderSlugs.blog.add(r.replace('/blog/', '')))
  } catch { /* manifest not found, skip prerender */ }

  app.use('/p', campaignPages(() => readFileSync(join(clientDist, 'index.html'), 'utf8'), SITE_URL))

  app.get('/{*path}', (req, res, next) => {
    const p = req.path
    if (p.startsWith('/api/') || p.startsWith('/assets/') || p.startsWith('/fonts/') || p.startsWith('/imgs/') || p.startsWith('/instagram/')) {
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
      if (p === '/') {
        const html = readFileSync(existsSync(file) ? file : join(clientDist, 'index.html'), 'utf8')
        res.set('Cache-Control', 'no-store').send(homepageWithPoster(html, lang))
        return
      }
      if (existsSync(file)) {
        if (p.startsWith('/products/')) {
          const slug = p.slice('/products/'.length)
          const html = refreshProductMetadata(readFileSync(file, 'utf8'), slug)
          res.set('Cache-Control', 'no-cache').send(embedProduct(html, slug) ?? html)
          return
        }
        res.sendFile(file)
        return
      }
    }

    // A product that was sold out or missing at startup has no prerendered page.
    if (p.startsWith('/products/')) {
      const html = embedProduct(readFileSync(join(clientDist, 'index.html'), 'utf8'), decodeURIComponent(p.slice('/products/'.length)))
      if (html) {
        res.set('Cache-Control', 'no-cache').send(html)
        return
      }
    }

    if (p.startsWith('/cart') || p.startsWith('/checkout') || p.startsWith('/login') || p.startsWith('/signup') || p.startsWith('/profile') || p.startsWith('/payment') || p.startsWith('/admin') || p.startsWith('/forgot-password') || p.startsWith('/complaints') || p.startsWith('/nda-request')) {
      return res.sendFile(join(clientDist, 'index.html'))
    }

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
