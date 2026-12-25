import type { Request, Response, NextFunction } from 'express'

// URL hygiene for legacy/duplicate paths left over from the previous
// (WordPress/WooCommerce) platform, reported in the GA4 tag-coverage CSV:
// - 301 www.albaharperfumes.com → apex domain
// - 301 trailing-slash duplicates → canonical no-slash path
// - 301 legacy /product/ and /product-category/ paths → current routes
// - 301 /Admin and other mixed-case spellings → /admin, where the staff app is installed
// - 404 for junk endpoints (.php, .oembed, .json, /wp-*) that used to
//   soft-404 through the SPA fallback with a 200 status
const CANONICAL_HOST = new URL(process.env.SERVER_URL || 'https://albaharperfumes.com').hostname

const SKIP_PREFIXES = ['/api/', '/assets/', '/imgs/', '/instagram/', '/sitemap']

function legacyPathRedirect(normalized: string): string | null {
  if (normalized.startsWith('/product/')) return `/products/${normalized.slice('/product/'.length)}`
  if (normalized.startsWith('/product-category/')) return '/products'
  if (/^\/admin(\/|$)/i.test(normalized) && !normalized.startsWith('/admin')) return `/admin${normalized.slice('/admin'.length)}`
  return null
}

function isJunkPath(path: string): boolean {
  return path.endsWith('.php') || path.endsWith('.oembed') || path.endsWith('.json') || path.startsWith('/wp-')
}

export function seoRedirects(req: Request, res: Response, next: NextFunction): void {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next()

  const host = (req.hostname || '').toLowerCase()
  if (host === `www.${CANONICAL_HOST}`) {
    res.redirect(301, `https://${CANONICAL_HOST}${req.originalUrl}`)
    return
  }

  const path = req.path
  if (path === '/' || SKIP_PREFIXES.some((p) => path.startsWith(p))) return next()

  const query = req.originalUrl.slice(path.length) // includes '?' when present
  const normalized = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path
  const target = legacyPathRedirect(normalized)

  if (target !== null || normalized !== path) {
    res.redirect(301, `${target ?? normalized}${query}`)
    return
  }

  // Campaign links always answer with the shop's own 404 page.
  if (isJunkPath(path) && !/^\/p\//i.test(path)) {
    res.status(404).json({ ok: false, error: 'Not found' })
    return
  }

  next()
}
