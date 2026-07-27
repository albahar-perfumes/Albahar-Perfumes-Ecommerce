// prerender.mjs — Generates SEO-optimized static HTML for all public routes.
// Run AFTER the Vite client build (`npm run build --prefix client`).
// Usage: node server/prerender.mjs

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import Database from 'better-sqlite3'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')
const CLIENT_DIST = process.env.PRERENDER_CLIENT_DIST || join(ROOT, 'client', 'dist')
const PRERENDER_DIR = join(CLIENT_DIST, '__prerender')
const DB_PATH = process.env.DATABASE_PATH || join(ROOT, 'data', 'store.db')
const SITE_URL = process.env.SITE_URL || 'https://albaharperfumes.com'

if (!existsSync(CLIENT_DIST)) {
  console.error(`[prerender] Client dist not found at ${CLIENT_DIST} — skipping prerender.`)
  process.exit(0)
}

const VITE_HTML = readFileSync(join(CLIENT_DIST, 'index.html'), 'utf-8')
const ASSET_TAGS = extractAssetTags(VITE_HTML)
const SPA_SHELL = buildSpaShell(ASSET_TAGS)

function extractAssetTags(html) {
  const scripts = []
  const links = []
  const headEnd = html.indexOf('</head>')
  const headContent = html.slice(0, headEnd)
  for (const m of headContent.matchAll(/<script[^>]*>[^<]*<\/script>/g)) scripts.push(m[0])
  for (const m of headContent.matchAll(/<link[^>]*>/g)) links.push(m[0])
  return { scripts, links }
}

function buildSpaShell({ scripts, links }) {
  const fontLink = links.find(l => l.includes('fonts.googleapis.com'))
  const iconLink = links.find(l => l.includes('footer-logo') || l.includes('icon'))
  return { fontLink: fontLink || '', iconLink: iconLink || '' }
}

function esc(s) {
  return (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function buildHtml({ lang, dir, title, description, ogImage, canonicalPath, jsonLd, hreflangEn, hreflangAr }) {
  const altEn = hreflangEn || canonicalPath
  const altAr = hreflangAr || canonicalPath
  const canonical = canonicalPath ? `${SITE_URL}${canonicalPath}` : SITE_URL
  title = esc(title || 'Al Bahar Perfumes')
  description = esc((description || 'Premium oud, bakhoor, and perfume oils in Kuwait.').slice(0, 160))

  return `<!doctype html>
<html lang="${lang}" dir="${dir}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${title}</title>
    <meta name="description" content="${description}" />
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${description}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Al Bahar Perfumes" />
    <meta property="og:url" content="${canonical}" />
${ogImage ? `    <meta property="og:image" content="${esc(ogImage)}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:image" content="${esc(ogImage)}" />
` : ''}
    <link rel="canonical" href="${canonical}" />
    <link rel="alternate" hreflang="en" href="${SITE_URL}${altEn}" />
    <link rel="alternate" hreflang="ar" href="${SITE_URL}${altAr}" />
    <link rel="alternate" hreflang="x-default" href="${canonical}" />
    ${SPA_SHELL.iconLink}
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    ${SPA_SHELL.fontLink}
    <!-- Vite assets -->
    ${ASSET_TAGS.links.filter(l => l.includes('stylesheet') || l.includes('.css')).join('\n    ')}
    <script>
      (function() {
        try {
          var locale = localStorage.getItem('locale') || '${lang}'
          document.documentElement.lang = locale
          document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr'
          if (localStorage.getItem('theme') === 'dark') document.documentElement.classList.add('dark')
          if (history.scrollRestoration) history.scrollRestoration = 'manual'
        } catch(e) {}
      })()
    </script>
${jsonLd ? `    <script type="application/ld+json">
${jsonLd}
    </script>
` : ''}
  </head>
  <body>
    <div id="root"></div>
    <noscript>JavaScript is required to browse Al Bahar Perfumes. يرجى تفعيل JavaScript لتصفح المتجر.</noscript>
    ${ASSET_TAGS.scripts.join('\n    ')}
  </body>
</html>`
}

function productJsonLd(p, slug, lang) {
  const name = esc(lang === 'ar' ? p.name_ar : p.name_en)
  const desc = esc((lang === 'ar' ? p.description_ar : p.description_en || '').slice(0, 300))
  const img = p.images ? (() => { try { const arr = JSON.parse(p.images); return arr[0] || null } catch { return p.images } })() : null
  const imgUrl = img ? `${SITE_URL}${img.startsWith('/') ? '' : '/'}${img}` : null
  return JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Product",
    "name": name,
    "description": desc,
    ...(imgUrl ? { "image": imgUrl } : {}),
    "brand": { "@type": "Brand", "name": "Al Bahar Perfumes" },
    "offers": {
      "@type": "Offer",
      "price": (p.price / 1000).toFixed(3),
      "priceCurrency": "KWD",
      "availability": p.stock > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      "url": `${SITE_URL}/products/${slug}`,
    },
  }, null, 2)
}

function blogJsonLd(p, lang) {
  return JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Article",
    "headline": esc(lang === 'ar' ? p.title_ar : p.title_en),
    "description": esc(((lang === 'ar' ? p.excerpt_ar : p.excerpt_en) || '').slice(0, 300)),
    "datePublished": p.created_at,
    "dateModified": p.updated_at || p.created_at,
    "publisher": { "@type": "Organization", "name": "Al Bahar Perfumes" },
  }, null, 2)
}

function writeFile(dir, filename, content) {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, filename), content, 'utf-8')
}

// ── MAIN ──

function main() {
  console.log('[prerender] Starting...')
  if (!existsSync(DB_PATH)) {
    console.error(`[prerender] Database not found at ${DB_PATH} — skipping prerender.`)
    process.exit(0)
  }

  const db = new Database(DB_PATH, { readonly: true })
  let count = 0
  let productCount = 0
  let blogCount = 0
  const staticCount = 7

  try {
    // ── Static pages ──
    const staticPages = [
      { path: '/', titleEn: 'Al Bahar Perfumes — Premium Oud, Bakhoor & Perfume Oils in Kuwait', titleAr: 'البحر للعطور — أفخر أنواع العود والبخور والعطور في الكويت', descEn: 'Discover premium oud oils, bakhoor, musk, and luxury perfumes in Kuwait. Shop authentic Arabian fragrances with fast delivery and exclusive discounts.', descAr: 'اكتشف أفخر أنواع العود والبخور والمسك والعطور الفاخرة في الكويت. تسوق العطور العربية الأصيلة مع توصيل سريع وخصومات حصرية.' },
      { path: '/products', titleEn: 'All Products — Al Bahar Perfumes', titleAr: 'جميع المنتجات — البحر للعطور', descEn: 'Browse our complete collection of oud oils, bakhoor, musk, perfume oils, and luxury fragrances. Filter by category, price, and size.' , descAr: 'تصفح مجموعتنا الكاملة من زيوت العود والبخور والمسك والعطور الفاخرة. تصفية حسب الفئة والسعر والحجم.' },
      { path: '/blog', titleEn: 'Blog — Al Bahar Perfumes', titleAr: 'المدونة — البحر للعطور', descEn: 'Latest articles and news from Al Bahar Perfumes. Discover perfume tips, scent guides, and product stories.' , descAr: 'أحدث المقالات والأخبار من البحر للعطور. اكتشف نصائح العطور وأدلة الروائح وقصص المنتجات.' },
      { path: '/services', titleEn: 'Services — Al Bahar Perfumes', titleAr: 'الخدمات — البحر للعطور', descEn: 'Perfume compliance services for brands. Allergen reports, safety sheets, IFRA certificates, and more.' , descAr: 'خدمات الامتثال للعطور للعلامات التجارية. تقارير المواد المسببة للحساسية وأوراق السلامة وشهادات IFRA والمزيد.' },
      { path: '/contact', titleEn: 'Contact Us — Al Bahar Perfumes', titleAr: 'اتصل بنا — البحر للعطور', descEn: 'Get in touch with Al Bahar Perfumes. We blend traditional Kuwaiti elegance with modern fragrances.' , descAr: 'تواصل مع البحر للعطور. نمزج بين الأناقة الكويتية التقليدية والعطور العصرية.' },
      { path: '/terms', titleEn: 'Terms & Conditions — Al Bahar Perfumes', titleAr: 'الشروط والأحكام — البحر للعطور', descEn: 'Terms and conditions for using the Al Bahar Perfumes website and services.' , descAr: 'الشروط والأحكام لاستخدام موقع وخدمات البحر للعطور.' },
    ]

    for (const sp of staticPages) {
      const slug = sp.path === '/' ? 'index' : sp.path.replace(/^\//, '').replace(/\//g, '-')
      for (const lang of ['en', 'ar']) {
        const dir = lang === 'ar' ? 'rtl' : 'ltr'
        const title = lang === 'ar' ? sp.titleAr : sp.titleEn
        const desc = lang === 'ar' ? sp.descAr : sp.descEn
        const html = buildHtml({ lang, dir, title, description: desc, canonicalPath: sp.path })
        writeFile(join(PRERENDER_DIR, lang), `${slug}.html`, html)
        count++
      }
    }

    // ── Product pages ──
    const products = db.prepare(
      'SELECT id, name_ar, name_en, description_ar, description_en, price, stock, images, slug, meta_title_ar, meta_title_en, meta_description_ar, meta_description_en, compare_at_price FROM products WHERE stock > 0'
    ).all()

    for (const p of products) {
      const slug = `products-${p.slug}`
      for (const lang of ['en', 'ar']) {
        const dir = lang === 'ar' ? 'rtl' : 'ltr'
        const title = esc(lang === 'ar' ? (p.meta_title_ar || p.name_ar) : (p.meta_title_en || p.name_en))
        const desc = (lang === 'ar' ? (p.meta_description_ar || p.description_ar) : (p.meta_description_en || p.description_en) || '').slice(0, 160)
        const img = p.images ? (() => { try { const arr = JSON.parse(p.images); return arr[0] || null } catch { return p.images } })() : null
        const ogImage = img ? `${SITE_URL}${img.startsWith('/') ? '' : '/'}${img}` : null
        const jsonLd = productJsonLd(p, p.slug, lang)
        const html = buildHtml({ lang, dir, title, description: desc, ogImage, canonicalPath: `/products/${p.slug}`, jsonLd })
        writeFile(join(PRERENDER_DIR, lang), `${slug}.html`, html)
        count++
      }
    }
    productCount = products.length

    // ── Blog post pages ──
    let posts = []
    try {
      posts = db.prepare(
        "SELECT id, title_ar, title_en, excerpt_ar, excerpt_en, image_url, slug, meta_title_ar, meta_title_en, meta_description_ar, meta_description_en, created_at, updated_at FROM blog_posts WHERE published = 1"
      ).all()
    } catch {
      console.log('[prerender] blog_posts table not found — skipping blog prerender')
    }

    for (const p of posts) {
      const slug = `blog-${p.slug}`
      for (const lang of ['en', 'ar']) {
        const dir = lang === 'ar' ? 'rtl' : 'ltr'
        const title = esc(lang === 'ar' ? (p.meta_title_ar || p.title_ar) : (p.meta_title_en || p.title_en))
        const desc = (lang === 'ar' ? (p.meta_description_ar || p.excerpt_ar || p.title_ar) : (p.meta_description_en || p.excerpt_en || p.title_en) || '').slice(0, 160)
        const ogImage = p.image_url || null
        const jsonLd = blogJsonLd(p, lang)
        const html = buildHtml({ lang, dir, title, description: desc, ogImage, canonicalPath: `/blog/${p.slug}`, jsonLd })
        writeFile(join(PRERENDER_DIR, lang), `${slug}.html`, html)
        count++
      }
    }

    blogCount = posts.length

    // ── Write manifest ──
    const manifest = {
      generatedAt: new Date().toISOString(),
      routes: staticPages.map(s => s.path),
      products: products.map(p => `/products/${p.slug}`),
      blog: posts.map(p => `/blog/${p.slug}`),
    }
    writeFile(PRERENDER_DIR, 'manifest.json', JSON.stringify(manifest, null, 2))

  } catch (err) {
    console.error('[prerender] Fatal error:', err)
    process.exit(1)
  } finally {
    db.close()
  }

  console.log(`[prerender] Done — generated ${count} HTML files (${productCount} products, ${blogCount} blog posts, ${staticCount} static pages)`)
}

main()
