import { test, expect } from 'vitest'
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
const PRERENDER_DIR = join(process.cwd(), 'dist', '__prerender')

const hasPrerender = existsSync(PRERENDER_DIR) && existsSync(join(PRERENDER_DIR, 'manifest.json'))

test.describe.skipIf(!hasPrerender)('prerendered HTML structure validation', () => {
  test('manifest.json exists and has required keys', () => {
    const manifest = JSON.parse(readFileSync(join(PRERENDER_DIR, 'manifest.json'), 'utf-8'))
    expect(manifest.generatedAt).toBeTruthy()
    expect(Array.isArray(manifest.routes)).toBe(true)
    expect(Array.isArray(manifest.products)).toBe(true)
    expect(Array.isArray(manifest.blog)).toBe(true)
    expect(manifest.routes.length).toBeGreaterThan(0)
  })

  test('generates both en and ar directories', () => {
    expect(existsSync(join(PRERENDER_DIR, 'en'))).toBe(true)
    expect(existsSync(join(PRERENDER_DIR, 'ar'))).toBe(true)
  })

  test('static pages exist in both locales', () => {
    for (const lang of ['en', 'ar']) {
      expect(existsSync(join(PRERENDER_DIR, lang, 'index.html'))).toBe(true)
      expect(existsSync(join(PRERENDER_DIR, lang, 'products.html'))).toBe(true)
      expect(existsSync(join(PRERENDER_DIR, lang, 'blog.html'))).toBe(true)
      expect(existsSync(join(PRERENDER_DIR, lang, 'contact.html'))).toBe(true)
      expect(existsSync(join(PRERENDER_DIR, lang, 'terms.html'))).toBe(true)
      expect(existsSync(join(PRERENDER_DIR, lang, 'services.html'))).toBe(true)
    }
  })

  test('static pages have correct HTML structure', () => {
    const html = readFileSync(join(PRERENDER_DIR, 'en', 'index.html'), 'utf-8')
    expect(html).toContain('<!doctype html>')
    expect(html).toContain('<title>')
    expect(html).toContain('<meta name="description"')
    expect(html).toContain('<meta property="og:title"')
    expect(html).toContain('<meta property="og:type" content="website"')
    expect(html).toContain('<link rel="canonical"')
    expect(html).toContain('hreflang="en"')
    expect(html).toContain('hreflang="ar"')
    expect(html).toContain('hreflang="x-default"')
    expect(html).toContain('<div id="root">')
    expect(html).toContain('<meta charset="UTF-8"')
  })

  test('en locale has lang=en and dir=ltr', () => {
    const html = readFileSync(join(PRERENDER_DIR, 'en', 'index.html'), 'utf-8')
    expect(html).toContain('<html lang="en" dir="ltr">')
  })

  test('ar locale has lang=ar and dir=rtl', () => {
    const html = readFileSync(join(PRERENDER_DIR, 'ar', 'index.html'), 'utf-8')
    expect(html).toContain('<html lang="ar" dir="rtl">')
  })

  test('product page has JSON-LD and og:image', () => {
    const files = readdirSync(join(PRERENDER_DIR, 'en'))
    const productFile = files.find(f => f.startsWith('products-') && f.endsWith('.html'))
    if (!productFile) return // no products in DB, skip

    const html = readFileSync(join(PRERENDER_DIR, 'en', productFile), 'utf-8')
    expect(html).toContain('application/ld+json')
    expect(html).toContain('@type')
    expect(html).toContain('Product')
    expect(html).toContain('Offer')
    expect(html).toContain('KWD')
  })

  test('product page has canonical URL with correct path', () => {
    const files = readdirSync(join(PRERENDER_DIR, 'en'))
    const productFile = files.find(f => f.startsWith('products-') && f.endsWith('.html'))
    if (!productFile) return

    const slug = productFile.replace('products-', '').replace('.html', '')
    const html = readFileSync(join(PRERENDER_DIR, 'en', productFile), 'utf-8')
    expect(html).toContain(`/products/${slug}`)
    expect(html).toContain(`canonical`)
  })

  test('blog page loads (if posts exist)', () => {
    const files = readdirSync(join(PRERENDER_DIR, 'en'))
    const blogFile = files.find(f => f.startsWith('blog-') && f.endsWith('.html'))
    if (!blogFile) return // no blog posts

    const html = readFileSync(join(PRERENDER_DIR, 'en', blogFile), 'utf-8')
    expect(html).toContain('application/ld+json')
    expect(html).toContain('Article')
    expect(html).toContain('Organization')
  })

  test('all HTML files contain SPA root div', () => {
    for (const lang of ['en', 'ar']) {
      const files = readdirSync(join(PRERENDER_DIR, lang))
      for (const file of files.slice(0, 3)) { // sample first 3 files
        const html = readFileSync(join(PRERENDER_DIR, lang, file), 'utf-8')
        expect(html).toContain('<div id="root">')
        expect(html).toContain('</html>')
      }
    }
  })

  test('no HTML files contain raw unescaped tags in meta', () => {
    for (const lang of ['en', 'ar']) {
      const files = readdirSync(join(PRERENDER_DIR, lang))
      for (const file of files.slice(0, 5)) {
        const html = readFileSync(join(PRERENDER_DIR, lang, file), 'utf-8')
        const titleMatch = html.match(/<title>([^<]+)<\/title>/)
        if (titleMatch) {
          expect(titleMatch[1]).not.toContain('<script')
          expect(titleMatch[1]).not.toContain('<img')
        }
      }
    }
  })
})
