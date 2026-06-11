import './env.js'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdirSync } from 'node:fs'
import * as Sentry from '@sentry/node'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import morgan from 'morgan'
import rateLimit from 'express-rate-limit'
import { initializeDb, closeDb } from '../db/index.js'
import { seedDatabase } from '../db/seed.js'
import { sessionMiddleware } from '../middleware/session.js'
import { requireAdmin } from '../middleware/auth.js'
import productRoutes from '../routes/products.js'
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
import paymentCheckoutRoutes from '../routes/payments/checkout.js'
import paymentCallbackRoutes from '../routes/payments/callbacks.js'
import paymentWebhookRoutes from '../routes/payments/webhook.js'
import paymentRefundRoutes from '../routes/payments/refund.js'
import instagramRoutes from '../routes/instagram.js'
import contactRoutes from '../routes/contact.js'
import deliveryRoutes from '../routes/delivery.js'
import sitemapRoutes from '../routes/sitemap.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const app = express()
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

app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      connectSrc: ["'self'", 'https://*.ingest.de.sentry.io'],
      imgSrc: ["'self'", 'data:'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
    },
  },
}))
app.use((_req, res, next) => {
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), interest-cohort=()')
  next()
})
app.use(morgan(isProduction ? 'combined' : 'dev'))
app.use(cors({
  origin: process.env.ALLOWED_ORIGIN || true,
  credentials: true,
}))
app.use(express.json({
  limit: '1mb',
  verify: (req, _res, buf: Buffer) => {
    (req as any).rawBody = buf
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
} catch (e) {
  console.error('FATAL: Database initialization failed:', e)
  process.exit(1)
}

const dataImgsDir = join(__dirname, '..', '..', 'data', 'imgs')
try {
  mkdirSync(dataImgsDir, { recursive: true })
} catch (e) {
  console.error('FATAL: Cannot create data/imgs directory:', e)
  process.exit(1)
}
app.use('/imgs', express.static(dataImgsDir))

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
app.use('/api/coupons', couponRoutes)
app.use('/api', paymentCheckoutRoutes)
app.use('/api', paymentCallbackRoutes)
app.use('/api', paymentWebhookRoutes)
app.use('/api', paymentRefundRoutes)
app.use('/api/instagram', instagramRoutes)
app.use('/api', contactRoutes)
app.use('/api', deliveryRoutes)

if (isProduction) {
  const clientDist = join(__dirname, '..', '..', 'client', 'dist')
  app.use(express.static(clientDist))
  app.all('/api/{*path}', (_req, res) => {
    res.status(404).json({ ok: false, error: 'API route not found' })
  })
  app.get('/{*path}', (_req, res) => {
    res.sendFile(join(clientDist, 'index.html'))
  })
}

Sentry.setupExpressErrorHandler(app)

app.use((_err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  res.status(500).json({ ok: false, error: 'Internal server error' })
})

const server = app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`)
  console.info('Backend ready. Frontend dev server should be running on http://localhost:5173')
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
