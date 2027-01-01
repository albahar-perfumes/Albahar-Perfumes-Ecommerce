import './env.js'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdirSync, existsSync, readFileSync, statSync } from 'node:fs'
import * as Sentry from '@sentry/node'
import express from 'express'
import compression from 'compression'
import cors from 'cors'
import helmet from 'helmet'
import morgan from 'morgan'
import rateLimit, { ipKeyGenerator } from 'express-rate-limit'
import { initializeDb, closeDb } from '../db/index.js'
import { seedDatabase } from '../db/seed.js'
import { startAbandonedOrderCleanup } from '../lib/abandonedOrders.js'
import { photoVersion, resizedPhoto } from '../lib/photos.js'
import { correlationMiddleware } from '../lib/logger.js'
import { syncIndex } from '../lib/elasticsearch.js'
import { sessionMiddleware } from '../middleware/session.js'
import { seoRedirects } from '../middleware/seo.js'
import { mountAdminRoutes } from '../routes/admin/index.js'
import { UPLOAD_DIR } from '../routes/admin/upload.js'
import { settings } from '../routes/settings.js'
import { menu } from '../routes/menu.js'
import { documents } from '../routes/documents.js'
import { library } from '../routes/library.js'
import { homepage, campaignPages } from '../routes/homepage.js'
import { policies } from '../routes/policies.js'
import { shipping } from '../routes/shipping.js'
import { startShipmentTracking } from '../lib/shipments.js'
import { shopPages } from '../routes/shopPages.js'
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
// Staff can search for a name, an email address or a phone number.
const redact = (url: string) => url.replace(/([?&](?:sig|token|q)=)[^&\s]*/g, '$1REDACTED')
morgan.token('redacted-url', (req) => redact((req as express.Request).originalUrl || req.url || ''))
morgan.token('redacted-referrer', (req) => redact(req.headers.referer || req.headers.referrer?.toString() || '-'))
app.use(morgan(isProduction
  ? ':remote-addr - :remote-user [:date[clf]] ":method :redacted-url HTTP/:http-version" :status :res[content-length] ":redacted-referrer" ":user-agent"'
  : ':method :redacted-url :status :response-time ms - :res[content-length]'))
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
app.use(['/assets', '/api/products', '/api/categories'], compression())
app.get(['/api/homepage', '/api/pages/:slug', '/api/policies/:slug'], compression())
// A 404 page can have any address, so this lists the private pages to leave out.
app.get(/^\/(?!(?:api|admin|cart|checkout|login|signup|forgot-password|reset-password|profile|orders|payment|documents|complaints|nda-request)(?:\/|$))/i, compression({
  // Content-Range counts uncompressed bytes, so a partial page must stay as it is.
  filter: (_req, res) => res.statusCode !== 206 && String(res.getHeader('Content-Type')).startsWith('text/html'),
}))
app.use(sessionMiddleware)
app.use(seoRedirects)

const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  // These have their own limits below, except health. The path here starts after /api.
  skip: (req) => req.path.startsWith('/auth/') || req.path.startsWith('/admin/') || req.path.startsWith('/health'),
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

// Staff in one branch share an internet address, so each account gets its own limit.
const adminLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user ? String(req.user.id) : ipKeyGenerator(req.ip ?? ''),
})
app.use('/api/admin/', adminLimiter)
// Shared branch phones must not keep staff or customer data on disk after logout.
app.use(['/api/admin', '/api/auth'], (_req, res, next) => {
  res.set('Cache-Control', 'private, no-store')
  next()
})

// Nothing catches the errors thrown here and below, so Sentry reports them before the process exits with status 1.
try {
  initializeDb()
  seedDatabase()
  startAbandonedOrderCleanup()
  startShipmentTracking()
} catch (e) {
  throw new Error('FATAL: Database initialization failed', { cause: e })
}

void syncIndex()

const dataImgsDir = join(__dirname, '..', '..', 'data', 'imgs')
try {
  mkdirSync(dataImgsDir, { recursive: true })
} catch (e) {
  throw new Error('FATAL: Cannot create data/imgs directory', { cause: e })
}
// Staff uploads can have their own folder. The catalogue photos stay in data/imgs.
const imageDirs = [...new Set([dataImgsDir, UPLOAD_DIR])]
app.get('/imgs/:name.webp', async (req, res) => {
  const base = String(req.params.name)
  // Older catalogue records use the English suffix for the same bakhoor photos.
  const bases = base.endsWith('-incense') ? [base, base.replace(/-incense$/, '-bakhoor')] : [base]
  const origPath = imageDirs.flatMap(dir => bases.flatMap(name => ['.webp', '.jpg', '.jpeg', '.png'].map(ext => join(dir, name + ext)))).find(path => existsSync(path))
  if (origPath) {
    const width = Number(req.query.w)
    const w = Number.isSafeInteger(width) && width > 0 && width <= 4096 ? width : 0
    const file = statSync(origPath)
    const etag = `W/"wp-${encodeURIComponent(base)}-${w}-${photoVersion(file)}"`
    if (req.headers['if-none-match'] === etag) { res.status(304).end(); return }
    const photo = await resizedPhoto(origPath, file, w).catch(() => null)
    if (!photo) { res.status(500).end(); return }
    if (photo !== 'unreadable') {
      res.setHeader('Cache-Control', 'public, max-age=86400')
      res.setHeader('ETag', etag)
      if (photo === 'original') res.sendFile(origPath)
      else res.type('image/webp').send(photo)
      return
    }
  }
  res.status(404).end()
})

app.use('/imgs', ...imageDirs.map(dir => express.static(dir)))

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
  throw new Error('FATAL: Cannot create server/public directory', { cause: e })
}
app.use(express.static(publicDir))

app.use('/', sitemapRoutes)
app.use('/', documents)
app.use('/', library)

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
app.use('/api', policies)
app.use('/api', shipping)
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
  const shell = () => readFileSync(join(clientDist, 'index.html'), 'utf8')

  // Missing campaign media must not return the HTML application shell.
  app.use('/g1', express.static(join(clientDist, 'g1')), (_req, res) => res.sendStatus(404))

  // The shop's 404 page below is for people, not for the staff app's files.
  app.use('/admin-app', express.static(join(clientDist, 'admin-app'), { redirect: false }), (_req, res) => res.sendStatus(404))
  app.get('/admin-sw.js', express.static(clientDist), (_req, res) => res.sendStatus(404))

  // The names contain a hash of the contents, so browsers can keep these files. They must not keep an error in place of one.
  app.use('/assets', express.static(join(clientDist, 'assets'), { immutable: true, maxAge: '1y', redirect: false }), (err: Error, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (!res.headersSent) res.set('Cache-Control', 'no-store')
    next(err)
  })

  app.use(express.static(clientDist, { index: false, redirect: false }))
  app.all('/api/{*path}', (_req, res) => {
    res.status(404).json({ ok: false, error: 'API route not found' })
  })
  app.use(['/assets', '/fonts', '/imgs', '/instagram'], (_req, res) => res.sendStatus(404))

  app.use('/p', campaignPages(shell, SITE_URL))
  app.use(shopPages(shell, SITE_URL))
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

let crashing = false

/** Stops after an error nothing caught. Sentry's own listeners have already taken the error and get up to 2 s to send it. */
function crash(message: string, error: unknown) {
  console.error(message, error)
  if (crashing) return
  crashing = true
  const exit = () => {
    try { closeDb() } finally { process.exit(1) }
  }
  setTimeout(exit, 2000)
  server.close()
  void Sentry.flush(2000).finally(exit)
}

process.on('unhandledRejection', (reason) => crash('Unhandled Promise rejection:', reason))

process.on('uncaughtException', (err) => crash('Uncaught exception:', err))
