import { Router } from 'express'
import { getDb } from '../db/index.js'
import { firstImage, productPage } from '../lib/productMetadata.js'
import {
  attribute, brand, breadcrumbs, categoryPath, copy, departments, fillShell, link, notFound, paragraphs, productList, readCategories, scriptJson, text, translate, type Lang,
} from '../lib/shopHtml.js'
import { homepageWithPoster } from './homepage.js'
import { publicProducts, sanitizeProduct } from './products.js'

type Query = Record<string, unknown>
type Page = { lang: Lang; site: string; path: string }
type Post = Record<'title_ar' | 'title_en' | 'slug' | 'created_at', string> & Record<
  'excerpt_ar' | 'excerpt_en' | 'body_ar' | 'body_en' | 'image_url' | 'updated_at' |
  'meta_title_ar' | 'meta_title_en' | 'meta_description_ar' | 'meta_description_en', string | null>

// These pages show private or changing content, so only the app fills them.
const appPages = /^\/(?:cart|checkout|login|signup|profile|orders\/[^/]+\/tracking|payment\/return|(?:forgot|reset)-password|complaints|nda-request|admin(?:\/.*)?)$/i

const fixedPages = {
  '/services': ['Services', 'Professional perfume compliance and certification services in Kuwait'],
  '/contact': ['Contact Us', 'Get in touch with {brand} in Kuwait'],
  '/terms': ['Terms & Conditions', null],
} as const

function catalogue(shell: string, page: Page, query: Query) {
  const { lang, site } = page
  const { category_slug: slug, category: id } = query
  const category = slug || id ? readCategories().find(c => slug ? c.slug === slug : String(c.id) === id) : undefined
  const saved = query.saved === '1'
  // Only the app can answer a search, a filter or a shopper's saved list.
  const listed = !saved && !['q', 'sku', 'sort', 'in_stock', 'min_price', 'max_price'].some(key => query[key])
  const products = listed && (category || !(slug || id)) ? getDb().prepare(`${publicProducts()} ${category ? 'WHERE category_id = ?' : ''} ORDER BY id DESC LIMIT 12`)
    .all(...category ? [category.id] : []) as Record<string, unknown>[] : []
  const title = saved ? translate(lang, 'Saved products') : category?.[`name_${lang}`] ?? translate(lang, 'Products')
  // The first row of the catalogue as it opens from the menu.
  const images = Object.keys(query).length ? [] : products.slice(0, 2).flatMap(({ images }) => firstImage(images as string | null) ?? [])
  const html = fillShell(shell, {
    ...page, path: category ? categoryPath(category.slug) : page.path, title: `${title} — ${brand}`,
    description: translate(lang, 'Shop premium perfumes, oud, incense, and musk oils in Kuwait'),
    head: images.flatMap(image => [[400, '(width < 768px)'], [800, '(min-width: 768px)']].map(([width, media]) =>
      `<link rel="preload" as="image" fetchpriority="high" media="${media}" href="${attribute(image)}?w=${width}" />`)).join('\n    '),
    root: copy(`${breadcrumbs(lang, site, category)}<h1>${text(title)}</h1>${departments(lang)}
      ${productList(products.map(sanitizeProduct) as unknown as Parameters<typeof productList>[0], lang, 'h2')}`),
  })
  return { html, status: (slug || id) && !category ? 404 : 200 }
}

function blog(shell: string, page: Page) {
  const { lang } = page
  const posts = getDb().prepare('SELECT * FROM blog_posts WHERE published = 1 ORDER BY created_at DESC LIMIT 20').all() as Post[]
  return fillShell(shell, {
    ...page, title: `${translate(lang, 'Blog')} — ${brand}`, description: translate(lang, 'Latest articles and news from Al Bahar Perfumes'),
    root: copy(`<h1>${translate(lang, 'Our Blog')}</h1>${posts.map(post =>
      `<h2>${link(`/blog/${post.slug}`, post[`title_${lang}`])}</h2>${paragraphs(post[`excerpt_${lang}`])}`).join('')}`),
  })
}

function blogPost(shell: string, page: Page, slug: string) {
  const { lang, path } = page
  const post = getDb().prepare('SELECT * FROM blog_posts WHERE slug = ? AND published = 1').get(slug) as Post | undefined
  if (!post) return null
  const title = post[`title_${lang}`], excerpt = post[`excerpt_${lang}`]
  const article = {
    '@context': 'https://schema.org', '@type': 'Article', headline: title, description: excerpt?.slice(0, 300),
    datePublished: post.created_at, dateModified: post.updated_at || post.created_at, publisher: { '@type': 'Organization', name: 'Al Bahar Perfumes' },
  }
  return fillShell(shell, {
    ...page, image: post.image_url, title: `${post[`meta_title_${lang}`] || title} — ${brand}`,
    description: (post[`meta_description_${lang}`] || excerpt)?.slice(0, 160),
    head: `<script data-served="${attribute(path)}" type="application/ld+json">${scriptJson(article)}</script>`,
    root: copy(`<p>${link('/blog', translate(lang, 'Back to Blog'))}</p><article><h1>${text(title)}</h1>${paragraphs(excerpt)}${paragraphs(post[`body_${lang}`])}</article>`),
  })
}

/** Answers every address of the shop with its current content, or with a real 404. Mount it after the API and the files. */
export function shopPages(shell: () => string, site: string) {
  // A pattern without parameters, because Express answers a malformed one such as /products/% with an error.
  return Router().get(/.*/, (req, res) => {
    const lang = req.query.lang === 'en' ? 'en' : 'ar'
    // The app opens an address with a slash at the end too.
    const address = req.path.replace(/(?<=.)\/$/, '')
    const page = { lang, site, path: address } as const
    const path = address.toLowerCase()
    const send = (html: string | null, status = 200) => {
      res.set('Cache-Control', 'no-cache')
      if (html) res.status(status).send(html)
      else res.status(404).send(notFound(shell(), lang, site))
    }
    if (path === '/') return void res.set('Cache-Control', 'no-store').send(homepageWithPoster(shell(), lang, site))
    if (appPages.test(path)) {
      return send(shell().replace('<title>', '<title data-served>').replace('<meta name="description"', '<meta data-served name="description"'))
    }
    if (path === '/products') {
      const { html, status } = catalogue(shell(), page, req.query)
      return send(html, status)
    }
    if (path === '/blog') return send(blog(shell(), page))
    if (Object.hasOwn(fixedPages, path)) {
      const [title, description] = fixedPages[path as keyof typeof fixedPages]
      const heading = translate(lang, title)
      return send(fillShell(shell(), { ...page, title: `${heading} — ${brand}`, root: copy(`<h1>${text(heading)}</h1>`),
        description: description ? translate(lang, description, { brand }) : `${heading} — ${brand}` }))
    }
    const [, kind, encoded] = address.match(/^\/(products|blog)\/([^/]+)$/i) ?? []
    if (!kind) return send(null)
    let slug: string
    try { slug = decodeURIComponent(encoded) } catch { return send(null) }
    send(kind.toLowerCase() === 'blog' ? blogPost(shell(), page, slug) : productPage(shell(), { ...page, slug, variant: req.query.variant }))
  })
}
