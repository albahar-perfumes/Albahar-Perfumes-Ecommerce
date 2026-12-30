import { Router } from 'express'
import { getDb } from '../db/index.js'
import { firstImage, productPage } from '../lib/productMetadata.js'
import {
  attribute, brand, breadcrumbs, categoryPath, copy, departments, fillShell, link, notFound, paragraphs, productList, readCategories, scriptJson, text, translate, type Lang,
} from '../lib/shopHtml.js'
import { policyDescription, policyParts, policyTitles, publicPolicies, type PolicyPage } from '../lib/policies.js'
import { bookData, bookFile, bookPath, inLanguage } from '../lib/library.js'
import { homepageWithPoster } from './homepage.js'
import { publishedBook, publishedBooks } from './library.js'
import { policyPage } from './policies.js'
import { EFFECTIVE_STOCK_SQL } from '../lib/stock.js'
import { productOrder, publicProducts, sanitizeProduct } from './products.js'

type Page = { lang: Lang; site: string; path: string }
type Post = Record<'title_ar' | 'title_en' | 'slug' | 'created_at', string> & Record<
  'excerpt_ar' | 'excerpt_en' | 'body_ar' | 'body_en' | 'image_url' | 'updated_at' |
  'meta_title_ar' | 'meta_title_en' | 'meta_description_ar' | 'meta_description_en', string | null>

// These pages show private or changing content, so only the app fills them. It also answers unknown staff addresses.
const appPages = /^\/(?:cart|checkout|login|signup|profile|orders\/[^/]+\/tracking|payment\/return|(?:forgot|reset)-password|complaints|nda-request|admin(?:\/.*)?)$/i

const fixedPages = {
  '/services': ['Services', 'Professional perfume compliance and certification services in Kuwait'],
  '/calculator': ['Perfume calculator', 'Free calculator for perfume makers: formula weights and cost, dilution, alcohol and water, accords and IFRA limits.'],
  '/contact': ['Contact Us', 'Get in touch with {brand} in Kuwait'],
  // The app fills these two with the store's earlier texts until staff publish them.
  '/terms': ['Terms & Conditions', null],
  '/privacy': ['Privacy policy', null],
} as const

function catalogue(shell: string, page: Page, query: URLSearchParams) {
  const { lang, site } = page
  const slug = query.get('category_slug')
  const category = slug ? readCategories().find(c => c.slug === slug) : undefined
  // The app shows an unknown category as an empty catalogue.
  const unknown = !category && !!(slug || query.get('category'))
  const saved = query.get('saved') === '1'
  const search = query.get('q'), sku = query.get('sku'), min = query.get('min_price'), max = query.get('max_price'), show = Number(query.get('show'))
  const filters: [string, string | number][] = []
  if (category) filters.push(['category_id = ?', category.id])
  if (sku) filters.push(['sku = ?', sku])
  if (min) filters.push(['current_price >= ?', Number(min)])
  if (max) filters.push(['current_price <= ?', Number(max)])
  if (query.get('in_stock') === '1') filters.push([`(${EFFECTIVE_STOCK_SQL}) > ?`, 0])
  // Only the app answers a search or a saved list. The search service has a request limit there.
  const products = !saved && !search && !unknown
    ? (getDb().prepare(`${publicProducts()} WHERE ${filters.map(([sql]) => sql).join(' AND ') || '1'}${productOrder(query.get('sort'))} LIMIT ?`)
        .all(...filters.map(([, value]) => value), Number.isSafeInteger(show) && show > 12 ? Math.min(show, 100) : 12) as Record<string, unknown>[]).map(sanitizeProduct)
    : []
  const title = saved ? translate(lang, 'Saved products') : category?.[`name_${lang}`] ?? translate(lang, 'Products')
  const crumb = saved || search ? { name: saved ? title : translate(lang, 'Search results'), to: `/products?${query}` } : undefined
  // The first row of the catalogue as it opens from the menu.
  const images = query.size ? [] : products.slice(0, 2).flatMap(({ images }) => firstImage(images) ?? [])
  const html = fillShell(shell, {
    ...page, path: slug ? categoryPath(slug) : page.path, title: `${title} — ${brand}`,
    description: translate(lang, 'Shop premium perfumes, oud, incense, and musk oils in Kuwait'),
    head: images.flatMap(image => [[400, '(width < 768px)'], [800, '(min-width: 768px)']].map(([width, media]) =>
      `<link rel="preload" as="image" fetchpriority="high" media="${media}" href="${attribute(image)}?w=${width}" />`)).join('\n    '),
    root: copy(`${breadcrumbs(lang, site, category, crumb)}<h1>${text(title)}</h1>${departments(lang)}
      ${productList(products, lang, 'h2')}`),
  })
  return { html, status: unknown ? 404 : 200 }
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
    head: `<script data-served="${attribute(path)}" lang="${lang}" type="application/ld+json">${scriptJson(article)}</script>`,
    root: copy(`<p>${link('/blog', translate(lang, 'Back to Blog'))}</p><article><h1>${text(title)}</h1>${paragraphs(excerpt)}${paragraphs(post[`body_${lang}`])}</article>`),
  })
}

function library(shell: string, page: Page) {
  const { lang } = page, title = translate(lang, 'Perfume library')
  const intro = translate(lang, 'Books on oud, bakhoor and perfume oils. Read the PDF in a new tab or download it for free without an account.')
  return fillShell(shell, {
    ...page, title: `${title} — ${brand}`, description: intro,
    root: copy(`<h1>${title}</h1><p>${intro}</p><ul>${publishedBooks().map(book =>
      `<li><h2>${link(inLanguage(bookPath(book.slug), lang), book[`title_${lang}`])}</h2><p>${translate(lang, book.language === 'ar' ? 'In Arabic' : 'In English')}</p>
        ${paragraphs(book[`description_${lang}`])}</li>`).join('')}</ul>`),
  })
}

function bookPage(shell: string, page: Page, slug: string) {
  const { lang, site } = page
  const book = publishedBook(slug)
  if (!book) return null
  const path = bookPath(book.slug), title = book[`title_${lang}`], description = book[`description_${lang}`]
  const image = book.cover && `${site}/imgs/${book.cover}`, file = bookFile(book.slug, lang)
  const megabytes = Math.round(book.size / 1024 / 1024 * 10) / 10
  const size = book.size < 1024 * 1024 ? translate(lang, '{size} KB', { size: Math.max(1, Math.round(book.size / 1024)) }) : translate(lang, '{size} MB', { size: megabytes })
  const more = publishedBooks().filter(other => other.slug !== book.slug).slice(0, 4)
  return fillShell(shell, {
    ...page, path, image, title: `${title} — ${brand}`, description: description.replace(/\s+/g, ' ').slice(0, 160),
    // The app adds its own copy, so it removes this one as it does the other served tags.
    head: `<script data-served lang="${lang}" type="application/ld+json">${scriptJson(bookData(book, lang, site))}</script>`,
    root: copy(`<p>${link(inLanguage('/library', lang), translate(lang, 'All books'))}</p><article><h1>${text(title)}</h1>
      <p>${translate(lang, book.language === 'ar' ? 'In Arabic' : 'In English')}</p>${paragraphs(description)}<p>PDF${lang === 'ar' ? '،' : ','} ${size}</p>
      <p><a href="${attribute(file)}" target="_blank" rel="noopener">${translate(lang, 'Read the book')}</a></p>
      <p>${link(`${file}&download`, translate(lang, 'Download'))}</p></article>
      ${more.length ? `<h2>${translate(lang, 'More books')}</h2><ul>${more.map(other => `<li>${link(inLanguage(bookPath(other.slug), lang), other[`title_${lang}`])}</li>`).join('')}</ul>` : ''}`),
  })
}

/** A published policy. Its text is HTML that passed the check in lib/policies.ts, so it goes out as it is. */
function policyDocument(shell: string, page: Page, { slug, html, live }: PolicyPage & { html: object }) {
  const { lang } = page, title = policyTitles[slug][lang]
  return fillShell(shell, {
    ...page, title: `${title} — ${brand}`, description: policyDescription(html[lang]) || `${title} — ${brand}`,
    root: copy(`<article><h1>${text(title)}</h1>${policyParts(html[lang]).html}</article>
      <nav aria-label="${translate(lang, 'Store policies')}"><ul>${publicPolicies(live).map(other => `<li>${link(`/${other}`, policyTitles[other][lang])}</li>`).join('')}</ul></nav>`),
  })
}

/** Answers every address of the shop with its current content, or with a real 404. Mount it after the API and the files. */
export function shopPages(shell: () => string, site: string) {
  // A pattern without parameters, because Express answers a malformed one such as /products/% with an error.
  return Router().get(/.*/, (req, res) => {
    // Reads a repeated value as the app does.
    const query = new URL(req.originalUrl, site).searchParams
    const { path } = req
    const lang = query.get('lang') === 'en' ? 'en' : 'ar'
    const page = { lang, site, path } as const
    const send = (html: string | null, status = 200) => {
      // An unpublished document continues here with its own instruction.
      if (!res.hasHeader('Cache-Control')) res.set('Cache-Control', 'no-cache')
      if (html) res.status(status).send(html)
      else res.status(404).send(notFound(shell(), lang, site))
    }
    if (path === '/') return void res.set('Cache-Control', 'no-store').send(homepageWithPoster(shell(), lang, site))
    if (appPages.test(path)) {
      return send(shell().replace('<title>', '<title data-served>').replace('<meta name="description"', '<meta data-served name="description"'))
    }
    if (path === '/products') {
      const id = query.get('category')
      const named = id && !query.get('category_slug') ? readCategories().find(category => category.id === Number(id)) : undefined
      if (named) {
        query.delete('category')
        query.set('category_slug', named.slug)
        return void res.redirect(`/products?${query}`)
      }
      const { html, status } = catalogue(shell(), page, query)
      return send(html, status)
    }
    if (path === '/blog') return send(blog(shell(), page))
    if (path === '/library') return send(library(shell(), page))
    const policy = policyPage(path.slice(1))
    if (policy?.html) return send(policyDocument(shell(), page, { ...policy, html: policy.html }))
    if (Object.hasOwn(fixedPages, path)) {
      const [title, description] = fixedPages[path as keyof typeof fixedPages]
      const heading = translate(lang, title)
      return send(fillShell(shell(), { ...page, title: `${heading} — ${brand}`, root: copy(`<h1>${text(heading)}</h1>`),
        description: description ? translate(lang, description, { brand }) : `${heading} — ${brand}` }))
    }
    const [, kind, encoded] = path.match(/^\/(products|blog|library)\/([^/]+)$/) ?? []
    if (!kind) return send(null)
    let slug: string
    try { slug = decodeURIComponent(encoded) } catch { return send(null) }
    if (kind === 'library') return send(bookPage(shell(), page, slug))
    send(kind === 'blog' ? blogPost(shell(), page, slug) : productPage(shell(), { ...page, slug, variants: query.getAll('variant') }))
  })
}
