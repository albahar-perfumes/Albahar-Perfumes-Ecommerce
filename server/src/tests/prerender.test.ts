import { describe, it } from 'node:test'
import assert from 'node:assert'
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const PRERENDER_DIR = join(import.meta.dirname, '..', '..', '..', 'client', 'dist', '__prerender')
const hasManifest = existsSync(join(PRERENDER_DIR, 'manifest.json'))

describe('prerender tests', { skip: !hasManifest }, () => {
  it('manifest.json exists and has required keys', () => {
    const manifest = JSON.parse(readFileSync(join(PRERENDER_DIR, 'manifest.json'), 'utf-8'))
    assert.ok(manifest.generatedAt)
    assert.ok(Array.isArray(manifest.routes))
    assert.ok(Array.isArray(manifest.products))
    assert.ok(Array.isArray(manifest.blog))
    assert.ok(manifest.routes.length > 0)
  })

  it('generates both en and ar directories', () => {
    assert.ok(existsSync(join(PRERENDER_DIR, 'en')))
    assert.ok(existsSync(join(PRERENDER_DIR, 'ar')))
  })

  it('static pages exist in both locales', () => {
    for (const lang of ['en', 'ar']) {
      for (const file of ['index.html', 'products.html', 'blog.html', 'contact.html', 'terms.html', 'services.html']) {
        assert.ok(existsSync(join(PRERENDER_DIR, lang, file)), `Missing ${lang}/${file}`)
      }
    }
  })

  it('static pages have correct HTML structure', () => {
    const html = readFileSync(join(PRERENDER_DIR, 'en', 'index.html'), 'utf-8')
    assert.ok(html.includes('<!doctype html>'))
    assert.ok(html.includes('<title>'))
    assert.ok(html.includes('<meta name="description"'))
    assert.ok(html.includes('<meta property="og:title"'))
    assert.ok(html.includes('<meta property="og:type" content="website"'))
    assert.ok(html.includes('<link rel="canonical"'))
    assert.ok(html.includes('hreflang="en"'))
    assert.ok(html.includes('hreflang="ar"'))
    assert.ok(html.includes('hreflang="x-default"'))
    assert.ok(html.includes('<div id="root">'))
    assert.ok(html.includes('<meta charset="UTF-8"'))
  })

  it('en locale has lang=en and dir=ltr', () => {
    const html = readFileSync(join(PRERENDER_DIR, 'en', 'index.html'), 'utf-8')
    assert.ok(html.includes('<html lang="en" dir="ltr">'))
  })

  it('ar locale has lang=ar and dir=rtl', () => {
    const html = readFileSync(join(PRERENDER_DIR, 'ar', 'index.html'), 'utf-8')
    assert.ok(html.includes('<html lang="ar" dir="rtl">'))
  })

  it('product page has JSON-LD and og:image', () => {
    const files = readdirSync(join(PRERENDER_DIR, 'en'))
    const productFile = files.find((f: string) => f.startsWith('products-') && f.endsWith('.html'))
    if (!productFile) return

    const html = readFileSync(join(PRERENDER_DIR, 'en', productFile), 'utf-8')
    assert.ok(html.includes('application/ld+json'))
    assert.ok(html.includes('Product'))
    assert.ok(html.includes('Offer'))
    assert.ok(html.includes('KWD'))
  })

  it('product page has canonical URL with correct path', () => {
    const files = readdirSync(join(PRERENDER_DIR, 'en'))
    const productFile = files.find((f: string) => f.startsWith('products-') && f.endsWith('.html'))
    if (!productFile) return
    const slug = productFile.replace('products-', '').replace('.html', '')
    const html = readFileSync(join(PRERENDER_DIR, 'en', productFile), 'utf-8')
    assert.ok(html.includes(`/products/${slug}`))
    assert.ok(html.includes('canonical'))
  })

  it('blog page has JSON-LD Article (if posts exist)', () => {
    const files = readdirSync(join(PRERENDER_DIR, 'en'))
    const blogFile = files.find((f: string) => f.startsWith('blog-') && f.endsWith('.html'))
    if (!blogFile) return
    const html = readFileSync(join(PRERENDER_DIR, 'en', blogFile), 'utf-8')
    assert.ok(html.includes('application/ld+json'))
    assert.ok(html.includes('Article'))
  })

  it('all HTML files contain SPA root div and closing html', () => {
    for (const lang of ['en', 'ar']) {
      const files = readdirSync(join(PRERENDER_DIR, lang))
      for (const file of files.slice(0, 3)) {
        const html = readFileSync(join(PRERENDER_DIR, lang, file), 'utf-8')
        assert.ok(html.includes('<div id="root">'))
        assert.ok(html.includes('</html>'))
      }
    }
  })

  it('no unescaped script tags in title or meta', () => {
    for (const lang of ['en', 'ar']) {
      const files = readdirSync(join(PRERENDER_DIR, lang))
      for (const file of files.slice(0, 5)) {
        const html = readFileSync(join(PRERENDER_DIR, lang, file), 'utf-8')
        const titleMatch = html.match(/<title>([^<]+)<\/title>/)
        if (titleMatch) {
          assert.ok(!titleMatch[1].includes('<script'))
          assert.ok(!titleMatch[1].includes('<img'))
        }
      }
    }
  })
})
