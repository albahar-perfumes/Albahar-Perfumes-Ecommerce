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
  // Only capture module scripts and CSS links, skip inline scripts (locale/theme)
  for (const m of headContent.matchAll(/<script[^>]*src="[^"]*"[^>]*><\/script>/g)) scripts.push(m[0])
  for (const m of headContent.matchAll(/<link[^>]*>/g)) links.push(m[0])
  return { scripts, links }
}

function buildSpaShell({ links }) {
  const iconLink = links.find(l => l.includes('footer-logo') || l.includes('icon'))
  return { iconLink: iconLink || '' }
}

function esc(s) {
  return (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function smartTrim(str, maxLen) {
  const s = (str || '').replace(/\s+/g, ' ').trim()
  if (s.length <= maxLen) return s
  const cut = s.lastIndexOf(' ', maxLen)
  return cut > maxLen / 2 ? s.slice(0, cut) : s.slice(0, maxLen)
}

function buildHtml({ lang, dir, title, description, ogImage, canonicalPath, jsonLd, firstImages }) {
  const canonical = canonicalPath ? `${SITE_URL}${canonicalPath}` : SITE_URL
  const enUrl = canonicalPath ? `${SITE_URL}${canonicalPath}?lang=en` : `${SITE_URL}?lang=en`
  const arUrl = canonicalPath ? `${SITE_URL}${canonicalPath}?lang=ar` : `${SITE_URL}?lang=ar`
  title = esc(title || 'Al Bahar Perfumes')
  description = esc(smartTrim(description, 160))

  const ga4Tag = process.env.VITE_GA4_ID
    ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${process.env.VITE_GA4_ID}"></script>
    <script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${process.env.VITE_GA4_ID}')</script>`
    : ''
  const clarityTag = process.env.VITE_CLARITY_ID
    ? `<script>(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y)})(window,document,"clarity","script","${process.env.VITE_CLARITY_ID}")</script>`
    : ''
  const pixelTag = process.env.VITE_META_PIXEL_ID
    ? `<script>!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${process.env.VITE_META_PIXEL_ID}');fbq('track','PageView')</script>
    <noscript><img height="1" width="1" style="display:none" src="https://www.facebook.com/tr?id=${process.env.VITE_META_PIXEL_ID}&ev=PageView&noscript=1"/></noscript>`
    : ''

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
    <link rel="alternate" hreflang="en" href="${enUrl}" />
    <link rel="alternate" hreflang="ar" href="${arUrl}" />
    <link rel="alternate" hreflang="x-default" href="${canonical}" />
    ${SPA_SHELL.iconLink}
    ${ASSET_TAGS.links.filter(l => l.includes('stylesheet') || l.includes('modulepreload')).join('\n    ')}
    ${canonicalPath.startsWith('/products/') && ogImage ? [800, 1600].map(w => `<link rel="preload" as="image" type="image/webp" fetchpriority="high" media="${w === 800 ? '(width < 768px)' : '(min-width: 768px)'}" href="${esc(ogImage.slice(SITE_URL.length))}?w=${w}" />`).join('\n    ') : ''}
    <script>
      (function() {
        var locale = '${lang}'
        try {
          var stored = localStorage.getItem('locale')
          if (stored && stored !== 'en' && stored !== 'ar') stored = JSON.parse(stored)
          if (stored === 'en' || stored === 'ar') locale = stored
        } catch(e) {}
        try {
          if (localStorage.getItem('theme') === 'dark') document.documentElement.classList.add('dark')
        } catch(e) {}
        document.documentElement.lang = locale
        document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr'
        ${firstImages ? `if (!location.search) {
          ${JSON.stringify(firstImages)}.forEach(function (path) {
            var image = document.createElement('link')
            image.rel = 'preload'
            image.as = 'image'
            image.fetchPriority = 'high'
            image.href = path + (matchMedia('(min-width: 768px)').matches ? '?w=800' : '?w=400')
            document.head.appendChild(image)
          })
        }` : ''}
        ${canonicalPath === '/' ? `var hero = document.createElement('link')
        hero.rel = 'preload'
        hero.as = 'image'
        hero.fetchPriority = 'high'
        hero.href = '/imgs/hero-' + locale + '-' + (document.documentElement.classList.contains('dark') ? 'dark' : 'light') + (matchMedia('(min-width: 768px)').matches ? '' : '-phone') + '.webp'
        document.head.appendChild(hero)` : ''}
        if (history.scrollRestoration) history.scrollRestoration = 'manual'
      })()
    </script>
${jsonLd ? `    <script type="application/ld+json">
${jsonLd}
    </script>
` : ''}${ga4Tag ? `
    ${ga4Tag}` : ''}${clarityTag ? `
    ${clarityTag}` : ''}${pixelTag ? `
    ${pixelTag}` : ''}
  </head>
  <body>
    <div id="root"></div>
    <noscript>JavaScript is required to browse Al Bahar Perfumes. يرجى تفعيل JavaScript لتصفح المتجر.</noscript>
    ${ASSET_TAGS.scripts.join('\n    ')}
  </body>
</html>`
}

function productJsonLd(p, slug, lang, reviewAgg) {
  const name = esc(lang === 'ar' ? p.name_ar : p.name_en)
  const desc = esc(smartTrim(lang === 'ar' ? p.description_ar : p.description_en || '', 300))
  const img = p.images ? (() => { try { const arr = JSON.parse(p.images); return arr[0] || null } catch { return p.images } })() : null
  const imgUrl = productImageUrl(img)
  const obj = {
    "@context": "https://schema.org",
    "@type": "Product",
    "name": name,
    "description": desc,
    "sku": p.sku,
    ...(imgUrl ? { "image": imgUrl } : {}),
    "brand": { "@type": "Brand", "name": "Al Bahar Perfumes" },
    "offers": {
      "@type": "Offer",
      "price": (p.price).toFixed(3),
      "priceCurrency": "KWD",
      "availability": p.stock > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      "url": `${SITE_URL}/products/${slug}`,
    },
  }
  if (reviewAgg && reviewAgg.count > 0) {
    obj.aggregateRating = {
      "@type": "AggregateRating",
      "ratingValue": Math.round(reviewAgg.avg_rating * 10) / 10,
      "reviewCount": reviewAgg.count,
    }
  }
  return JSON.stringify(obj, null, 2)
}

function productImageUrl(img) {
  if (!img) return null
  const filename = img.replace(/^\/?imgs\//, '').replace(/\.[^.]+$/, '.webp')
  return `${SITE_URL}/imgs/${encodeURIComponent(filename)}`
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

    // Match the first row of the unfiltered catalogue, including sold-out items.
    const firstImages = db.prepare('SELECT images FROM products ORDER BY id DESC LIMIT 2').all().flatMap(({ images }) => {
      try {
        const first = JSON.parse(images)?.[0]
        return typeof first === 'string' && first ? [productImageUrl(first).slice(SITE_URL.length)] : []
      } catch { return [] }
    })
    for (const sp of staticPages) {
      const slug = sp.path === '/' ? 'index' : sp.path.replace(/^\//, '').replace(/\//g, '-')
      for (const lang of ['en', 'ar']) {
        const dir = lang === 'ar' ? 'rtl' : 'ltr'
        const title = lang === 'ar' ? sp.titleAr : sp.titleEn
        const desc = lang === 'ar' ? sp.descAr : sp.descEn
        const html = buildHtml({ lang, dir, title, description: desc, canonicalPath: sp.path, firstImages: sp.path === '/products' ? firstImages : null })
        writeFile(join(PRERENDER_DIR, lang), `${slug}.html`, html)
        count++
      }
    }

    // ── Product pages ──
    const products = db.prepare(
      `SELECT * FROM (SELECT id, sku, name_ar, name_en, description_ar, description_en, price,
        COALESCE((SELECT SUM(stock) FROM product_variants WHERE product_id = products.id), products.stock) AS stock,
        images, slug, meta_title_ar, meta_title_en, meta_description_ar, meta_description_en, compare_at_price
       FROM products) WHERE stock > 0`
    ).all()

    const avgRatingStmt = db.prepare('SELECT AVG(rating) as avg_rating, COUNT(*) as count FROM reviews WHERE product_id = ?')
    const reviewCache = new Map()
    function getReviewAgg(productId) {
      if (reviewCache.has(productId)) return reviewCache.get(productId)
      const row = avgRatingStmt.get(productId)
      reviewCache.set(productId, row)
      return row
    }

    for (const p of products) {
      const slug = `products-${p.slug}`
      for (const lang of ['en', 'ar']) {
        const dir = lang === 'ar' ? 'rtl' : 'ltr'
        const title = esc(lang === 'ar' ? (p.meta_title_ar || p.name_ar) : (p.meta_title_en || p.name_en))
        const desc = smartTrim(lang === 'ar' ? (p.meta_description_ar || p.description_ar) : (p.meta_description_en || p.description_en) || '', 160)
        const img = p.images ? (() => { try { const arr = JSON.parse(p.images); return arr[0] || null } catch { return p.images } })() : null
        const ogImage = productImageUrl(img)
        const reviewAgg = getReviewAgg(p.id)
        const jsonLd = productJsonLd(p, p.slug, lang, reviewAgg)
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
        const desc = smartTrim(lang === 'ar' ? (p.meta_description_ar || p.excerpt_ar || p.title_ar) : (p.meta_description_en || p.excerpt_en || p.title_en) || '', 160)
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
