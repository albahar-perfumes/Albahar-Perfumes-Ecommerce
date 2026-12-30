import { Router } from 'express'
import { getDb } from '../db/index.js'
import { bookPath } from '../lib/library.js'
import { publicPolicies } from '../lib/policies.js'
import { EFFECTIVE_STOCK_SQL } from '../lib/stock.js'
import { livePolicies } from './policies.js'

const router = Router()

router.get('/sitemap.xml', (_req, res) => {
  const db = getDb()
  const products = db.prepare(`SELECT slug, updated_at FROM products WHERE ${EFFECTIVE_STOCK_SQL} > 0`).all() as { slug: string; updated_at: string }[]
  const categories = db.prepare("SELECT slug FROM categories").all() as { slug: string }[]
  const blogPosts = db.prepare("SELECT slug, updated_at FROM blog_posts WHERE published = 1").all() as { slug: string; updated_at: string }[]

  const books = db.prepare('SELECT slug, updated_at FROM library_books WHERE published = 1 ORDER BY position, id').all() as { slug: string; updated_at: string }[]

  const baseUrl = 'https://albaharperfumes.com'

  type UrlEntry = { url: string; priority: string; changefreq: string; lastmod?: string }

  const staticPages: UrlEntry[] = [
    { url: '/', priority: '1.0', changefreq: 'daily' },
    { url: '/products', priority: '0.9', changefreq: 'daily' },
    { url: '/contact', priority: '0.5', changefreq: 'monthly' },
    { url: '/services', priority: '0.5', changefreq: 'monthly' },
    { url: '/calculator', priority: '0.6', changefreq: 'monthly' },
    ...publicPolicies(livePolicies()).map(slug => ({ url: `/${slug}`, priority: '0.3', changefreq: 'monthly' })),
    { url: '/blog', priority: '0.6', changefreq: 'weekly' },
    ...books.length ? [{ url: '/library', priority: '0.6', changefreq: 'weekly' }] : [],
  ]

  const blogUrls: UrlEntry[] = blogPosts.map(p => ({
    url: `/blog/${p.slug}`,
    priority: '0.7',
    changefreq: 'weekly',
    lastmod: p.updated_at?.split('T')[0] || new Date().toISOString().split('T')[0],
  }))

  const bookUrls: UrlEntry[] = books.map(book => ({
    url: bookPath(book.slug),
    priority: '0.7',
    changefreq: 'monthly',
    lastmod: book.updated_at.split(' ')[0],
  }))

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

  const allUrls: UrlEntry[] = [...staticPages, ...categoryUrls, ...productUrls, ...blogUrls, ...bookUrls]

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
