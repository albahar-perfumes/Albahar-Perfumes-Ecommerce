import { Router } from 'express'
import { getDb } from '../db/index.js'

const router = Router()

router.get('/sitemap.xml', (_req, res) => {
  const db = getDb()
  const products = db.prepare("SELECT slug, updated_at FROM products WHERE stock > 0").all() as { slug: string; updated_at: string }[]
  const categories = db.prepare("SELECT slug FROM categories").all() as { slug: string }[]

  const baseUrl = 'https://albaharperfumes.com'

  type UrlEntry = { url: string; priority: string; changefreq: string; lastmod?: string }

  const staticPages: UrlEntry[] = [
    { url: '/', priority: '1.0', changefreq: 'daily' },
    { url: '/products', priority: '0.9', changefreq: 'daily' },
    { url: '/contact', priority: '0.5', changefreq: 'monthly' },
    { url: '/services', priority: '0.5', changefreq: 'monthly' },
  ]

  const categoryUrls: UrlEntry[] = categories.map(c => ({
    url: `/products?category_slug=${c.slug}`,
    priority: '0.7',
    changefreq: 'weekly',
  }))

  const productUrls = products.map(p => ({
    url: `/products/${p.slug}`,
    priority: '0.8',
    changefreq: 'weekly',
    lastmod: p.updated_at?.split('T')[0] || new Date().toISOString().split('T')[0],
  }))

  const allUrls: UrlEntry[] = [...staticPages, ...categoryUrls, ...productUrls]

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${allUrls.map(u => `  <url>
    <loc>${baseUrl}${u.url}</loc>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
    ${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}
  </url>`).join('\n')}
</urlset>`

  res.header('Content-Type', 'application/xml')
  res.header('Cache-Control', 'public, max-age=3600')
  res.send(xml)
})

export default router
