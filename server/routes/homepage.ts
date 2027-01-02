import { Router, type ErrorRequestHandler, type Request, type Response } from 'express'
import { z } from 'zod'
import { getDb } from '../db/index.js'
import {
  destinationPath, fillSections, houseHero, matchesChoice, originalSections, pageImage, pageTooLarge, questionLimit, rowLimit, sectionLimit,
  type HeroDestination, type HeroTarget, type HomeHero, type HomeSection, type PageEditor, type PageSearch, type PageSummary,
} from '../lib/homepage.js'
import { bookItems, reviewCount, reviewItems, rowItems } from '../lib/homepageItems.js'
import { bookPath, inLanguage } from '../lib/library.js'
import { catalog } from '../lib/pricing.js'
import { getSettings } from '../lib/settings.js'
import { copy, departments, fillShell, link, notFound, paragraphs, productList, productPath, scriptJson, text, translate, type Lang } from '../lib/shopHtml.js'
import { requirePermission } from '../middleware/auth.js'
import { featuredProducts } from './products.js'
import { signPagePreview, validPagePreview } from '../lib/token.js'
import { mediaUrls, receiveMedia, serveMedia, validMedia } from '../lib/homepageMedia.js'

const caption = z.object({ title: z.string().max(40), cta: z.string().max(24), alt: z.string().max(160) }).strict()
const percent = z.number().int().min(0).max(100)
const photo = z.object({
  url: z.string().regex(/^\/api\/homepage\/media\/[a-f0-9-]{36}\.webp$/),
  width: z.number().int().positive(), height: z.number().int().positive(),
}).strict()
const video = z.string().regex(/^\/(?:g1\/saffron(?:-phone)?|api\/homepage\/media\/[a-f0-9-]{36})\.mp4$/)
function translated(limit: number) {
  const value = z.string().max(limit).regex(/[^\s\p{Cf}]/u)
  return z.object({ ar: value, en: value }).strict()
}
const crop = z.object({ poster: photo.nullable(), video: video.nullable(), x: percent, y: percent }).strict()
const destination = z.union([
  z.object({ type: z.literal('house') }).strict(), z.object({ type: z.literal('all') }).strict(),
  z.object({ type: z.literal('category'), id: z.number().int().positive() }).strict(),
  z.object({ type: z.literal('product'), id: z.number().int().positive(),
    // Earlier pages only stored the ID. They can still be opened and saved as drafts.
    choice: z.object({ sku: z.string(), name_ar: z.string(), name_en: z.string() }).strict().optional(),
  }).strict(),
])
const hero = z.object({
  kind: z.enum(['still', 'video']), ar: caption, en: caption, destination,
  desk: crop, mobile: crop.extend({ alt: translated(160).optional() }).nullable(), shade: z.number().int().min(66).max(96),
  text: translated(100).nullable().optional(),
}).strict()
const image = photo.extend({ alt: translated(160) })
const illustrated = { title: translated(100), desk: image, mobile: image.nullable() }
const faq = z.object({
  title: translated(100), items: z.array(z.object({
    question: translated(240), answer: z.union([translated(1000), z.literal('returns')]),
  }).strict()).min(1).max(questionLimit),
}).strict()
const chosen = {
  ids: z.array(z.number().int().positive()).max(rowLimit).refine(ids => new Set(ids).size === ids.length),
  count: z.union([z.literal(4), z.literal(8)]),
}
const rowSource = z.object({
  ...chosen, source: z.enum(['chosen', 'category', 'sale']), category: z.number().int().positive().nullable(),
}).strict()
const hidden = z.boolean()
const sections = z.array(z.discriminatedUnion('type', [
  z.object({ type: z.literal('hero'), hidden, content: hero }).strict(),
  z.object({ type: z.literal('banner'), hidden, content: z.object({ ...illustrated, destination, cta: translated(40) }).strict() }).strict(),
  z.object({ type: z.literal('text-image'), hidden, content: z.object({ ...illustrated, text: translated(2000) }).strict() }).strict(),
  z.object({ type: z.literal('faq'), hidden, content: faq }).strict(),
  z.object({ type: z.literal('product-row'), hidden, content: rowSource.extend({ title: translated(100) }) }).strict(),
  z.object({ type: z.literal('reviews'), hidden, content: z.object({
    title: translated(100), count: z.union([z.literal(3), z.literal(6)]),
  }).strict() }).strict(),
  z.object({ type: z.literal('library'), hidden, content: z.object({
    ...chosen, title: translated(100), source: z.enum(['chosen', 'latest']),
  }).strict() }).strict(),
])).min(1).max(sectionLimit)
const revision = z.number().int().nonnegative()
const edit = z.object({ revision, sections }).strict()
const command = z.object({ revision }).strict()
const withoutSections = command.transform(({ revision }) => ({ revision, sections: null }))
const search = z.object({ title: translated(60), description: z.object({ ar: z.string().max(160), en: z.string().max(160) }).strict() }).strict()
const slugs = z.string().max(60).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
const legacy = z.tuple([z.object({ type: z.literal('hero'), content: hero }).strict()])

type Page = {
  slug: string; kind: PageSummary['kind']; search: string | null
  revision: number
  draft: string | null; updated_by: number | null; updated_at: string | null
  published: string | null; published_by: number | null; published_at: string | null
  previous: string | null
}
const editable = "SELECT * FROM pages WHERE kind IN ('home', 'campaign')"
function readPage(slug: string) {
  return getDb().prepare(`${editable} AND slug = ?`).get(slug) as Page | undefined
}
function readPages() {
  return getDb().prepare(`${editable} ORDER BY kind = 'home' DESC, rowid DESC`).all() as Page[]
}
function readHome() { return readPage('home')! }
function readSearch(page: Page) { return page.search ? JSON.parse(page.search) as PageSearch : null }
function readSections(json: string | null): HomeSection[] | null {
  if (!json) return null
  try {
    const value: unknown = JSON.parse(json)
    const parsed = sections.safeParse(value)
    if (parsed.success) {
      for (const section of parsed.data) {
        if (section.type === 'hero') fillPhoneAlt(section.content)
      }
      return parsed.data
    }
    const old = legacy.safeParse(value)
    if (!old.success) return null
    const campaign = old.data[0].content
    fillPhoneAlt(campaign)
    return originalSections(campaign)
  }
  catch { return null }
}
// Earlier campaigns had one description for both files. Preserve that text on
// the independent phone crop before an editor changes the desktop image.
function fillPhoneAlt(hero: typeof houseHero) {
  if (hero.mobile && !hero.mobile.alt) hero.mobile.alt = { ar: hero.ar.alt, en: hero.en.alt }
}
function complete(section: HomeSection) {
  if (section.type === 'product-row') {
    const { source, ids, category } = section.content
    return source === 'chosen' ? ids.length > 0 : source === 'sale' || category !== null
  }
  if (section.type === 'library') return section.content.source === 'latest' || section.content.ids.length > 0
  if (section.type !== 'hero') return true
  const h = section.content
  if (h.mobile?.poster && !h.mobile.alt) return false
  if (h.kind === 'video' ? !h.desk.video : h.desk.video || h.mobile?.video) return false
  return [h.ar, h.en].every(c => Object.values(c).every(s => /[^\s\p{Cf}]/u.test(s)))
}
function publishedSections(page: Page) {
  // An unpublished campaign keeps its last version only for staff.
  if (page.kind === 'campaign' && !page.published) return null
  for (const encoded of [page.published, page.previous]) {
    const list = readSections(encoded)
    if (list?.every(s => complete(s) && validMedia(s))) return list
  }
  return null
}
function visible(list: HomeSection[]) { return list.filter(section => !section.hidden) }
// The homepage always has something to show. A campaign page needs a publication.
function liveSections(page: Page) {
  const list = publishedSections(page) ?? (page.kind === 'home' ? originalSections() : null)
  return list && visible(list)
}
// Read products, prices, reviews and books on every request. A sale can end, a review can
// lose its approval, and staff can unpublish a book, long after the page was published.
function filled(list: HomeSection[]) {
  const shows = (type: HomeSection['type']) => list.some(s => s.type === type && !s.hidden)
  return fillSections(list, rowItems, shows('reviews') ? reviewItems() : [], shows('library') ? bookItems() : [])
}
function storefront(page: Page) {
  const list = liveSections(page)
  return list && filled(list)
}

function shoppingTarget(destination: HeroDestination): HeroTarget | null {
  if (destination.type === 'all') return { path: '/products' }
  if (destination.type === 'category') {
    const slug = getDb().prepare('SELECT slug FROM categories WHERE id=?').pluck().get(destination.id)
    return typeof slug === 'string' ? { path: `/products?category_slug=${encodeURIComponent(slug)}` } : null
  }
  const house = destination.type === 'house'
  const row = getDb().prepare(`SELECT slug, current_price AS price, list_price,
      CASE WHEN NOT EXISTS (SELECT 1 FROM product_variants WHERE product_id=products.id) THEN volume END AS volume
    FROM ${catalog} WHERE ${house ? 'sku' : 'id'}=?`).get(house ? 'MUSK-SAFFRON' : destination.id) as
      { slug: string; price: number; list_price: number | null; volume: string | null } | undefined
  if (!row) return null
  const { slug, ...product } = row
  const path = destinationPath(slug)
  return path ? { path, product } : null
}

function embed(id: string, data: object) { return `<script id="${id}" type="application/json">${scriptJson(data)}</script>` }

/** The text, size and price under the title of a hero, as the client shows them. */
function heroCopy({ text: words, desk, destination }: HomeHero, target: HeroTarget | null, lang: Lang) {
  const scent = words === undefined && !desk.poster && destination.type === 'house' && target ? translate(lang, 'Warm saffron and white musk') : words?.[lang]
  const { product } = target ?? {}
  if (!product) return paragraphs(scent)
  const numbers = lang === 'ar' ? 'ar-KW-u-nu-arab' : 'en'
  const money = (value: number) => `<bdi>${value.toLocaleString(numbers, { minimumFractionDigits: 3, useGrouping: lang === 'ar' })} ${translate(lang, 'KWD')}</bdi>`
  const volume = product.volume === 'set' ? '' : product.volume ?? ''
  const amount = volume.match(/^((?:\d+\s*[×x]\s*)?\d+(?:\.\d+)?)\s*ml$/i)?.[1].split(/\s*[×x]\s*/i).map(value => Number(value).toLocaleString(numbers)).join(' × ')
  const size = amount ? `${amount} ${translate(lang, 'ml')}` : volume
  return `${paragraphs(scent)}<p>${size && `<bdi>${text(size)}</bdi> `}${product.list_price != null && product.list_price > product.price ? `<del>${money(product.list_price)}</del> ` : ''}${money(product.price)}</p>`
}

/** The words and links of one section, as the client shows them. */
function sectionCopy({ type, content }: ReturnType<typeof filled>[number], lang: Lang): string {
  const title = text('title' in content ? content.title[lang] : content[lang].title)
  if (type === 'hero' || type === 'banner') {
    const target = shoppingTarget(content.destination)
    const cta = type === 'hero' ? content[lang].cta : content.cta[lang]
    const tag = type === 'hero' ? 'h1' : 'h2'
    return `<${tag}>${title}</${tag}>${type === 'hero' ? heroCopy(content, target, lang) : ''}<p>${link(target?.path ?? '/products', target ? cta : translate(lang, 'Browse products'))}</p>`
  }
  const heading = `<h2>${title}</h2>`
  if (type === 'text-image') return heading + paragraphs(content.text[lang])
  if (type === 'faq') return heading + content.items.map(({ question, answer }) => `<h3>${text(question[lang])}</h3>${paragraphs(answer === 'returns'
    ? translate(lang, 'Return sealed products in their original condition within {days} days of delivery. At the branch, we refund you using your original payment method unless you agree to another one.', { days: getSettings().returnDays })
    : answer[lang])}`).join('')
  if (type === 'reviews') return `${heading}<ul>${content.reviews.map(({ comment, name, product }) => `<li><blockquote dir="auto">${text(comment)}</blockquote>
    <p>${text(name[lang] ?? translate(lang, 'Customer'))}, ${link(productPath(product.slug), product[`name_${lang}`])}</p></li>`).join('')}</ul>`
  if (type === 'library') return `${heading}<ul>${content.books.map(book => `<li><h3>${link(inLanguage(bookPath(book.slug), lang), book[`title_${lang}`])}</h3>
    <p>${translate(lang, book.language === 'ar' ? 'In Arabic' : 'In English')}</p></li>`).join('')}</ul><p>${link(inLanguage('/library', lang), translate(lang, 'All books'))}</p>`
  return `<h2>${content.path ? link(content.path, content.title[lang]) : title}</h2>${productList(content.products, lang, 'h3')}`
}

function posters({ desk, mobile }: HomeHero) {
  const phone = (mobile ?? desk).poster?.url ?? '/g1/portrait.webp'
  const desktop = desk.poster?.url ?? '/g1/horizon.webp'
  return { phone, desktop, preloads: `<link rel="preload" as="image" fetchpriority="high" media="(max-width: 660px)" href="${phone}">
    <link rel="preload" as="image" fetchpriority="high" media="(width > 660px)" href="${desktop}">` }
}

// Search results show this text until staff write their own.
const homeSearch: PageSearch = {
  title: { ar: 'البحر للعطور — أفخر أنواع العود والبخور والعطور في الكويت', en: 'AlBahar Perfumes — Premium Oud, Bakhoor & Perfume Oils in Kuwait' },
  description: {
    ar: 'اكتشف أفخر أنواع العود والبخور والمسك والعطور الفاخرة في الكويت. تسوق العطور العربية الأصيلة مع توصيل سريع وخصومات حصرية.',
    en: 'Discover premium oud oils, bakhoor, musk, and luxury perfumes in Kuwait. Shop authentic Arabian fragrances with fast delivery and exclusive discounts.',
  },
}

/** Puts the stylesheets of the build in the place of its module script, and that script at the end of the body.
 * On a slow connection the script otherwise delays the styles and the hero image.
 * Only for the homepage, because blog posts painted later with their stylesheets first. */
function scriptLast(shell: string) {
  const stylesheet = /\s*<link rel="stylesheet"[^>]*>/g, module = /\s*<script type="module"[^>]*><\/script>/
  const script = shell.match(module)?.[0]
  if (!script) return shell
  const styles = shell.match(stylesheet)?.join('') ?? ''
  return shell.replace(stylesheet, '').replace(module, () => styles).replace(/(?=\s*<\/body>)|$/, () => script)
}

export function homepageWithPoster(shell: string, lang: Lang = 'ar', site = 'https://albaharperfumes.com') {
  const page = readHome()
  const search = readSearch(page) ?? homeSearch
  const sections = storefront(page)!
  const current = sections[0]?.type === 'hero' ? sections[0].content : null
  const target = current ? shoppingTarget(current.destination) : undefined
  const script = embed('published-home', { sections, target, search, featured: featuredProducts() })
  // The painted opening below already holds the title and link of the first section.
  const words = copy((current ? heroCopy(current, target ?? null, lang) : '') + sections.slice(current ? 1 : 0).map(section => sectionCopy(section, lang)).join('') + departments(lang, true))
  const html = {
    lang, site, path: '/', title: search.title[lang], description: search.description[lang].trim(),
    image: `${site}${current?.desk.poster?.url ?? '/g1/horizon.webp'}`,
  }
  const ordered = scriptLast(shell)
  if (!current) return fillShell(ordered, { ...html, root: words + script })
  // Uploaded paths have already passed the local WebP URL schema above.
  const { desk, shade } = current
  const mobile = current.mobile ?? desk
  const { phone, desktop, preloads } = posters(current)
  const headings = (['ar', 'en'] as const).map(lang => {
    const edited = current[lang].title !== houseHero[lang].title
    return `<h1 class="home-headline" lang="${lang}"${edited || desk.poster ? ' data-edited="true"' : ''}${edited || mobile.poster ? ' data-phone-edited="true"' : ''}>${text(current[lang].title)}</h1>`
  }).join('')
  return fillShell(ordered, { ...html, head: preloads, root: `
    <main class="home-page">
    <section class="home-hero home-opening" data-house="${!desk.poster}" data-phone-house="${!mobile.poster}"
      style="--home-focus:${desk.x}% ${desk.y}%;--phone-focus:${mobile.x}% ${mobile.y}%;--home-shade:${shade / 100};--home-tint:${(shade - 66) / 100}">
      <div class="home-scene" aria-hidden="true"><picture>
        <source media="(max-width: 660px)" srcset="${phone}">
        <img src="${desktop}" alt="" width="${desk.poster?.width ?? 4400}" height="${desk.poster?.height ?? 1000}" fetchpriority="high">
      </picture></div>
      <div class="home-caption">
        ${headings}
        <div class="home-action">${target?.product ? '<div class="home-offer" aria-hidden="true"></div>' : ''}<a id="opening-link" class="home-primary" href="${target?.path ?? '/products'}">
          <span lang="ar">${text(target ? current.ar.cta : 'تصفح المنتجات')}</span><span lang="en">${text(target ? current.en.cta : 'Browse products')}</span>
          <svg class="home-arrow" width="23" height="23" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 12h16m-6-6 6 6-6 6" /></svg>
        </a></div>
      </div>
    </section>
    </main>
    ${words}${script}
  ` })
}

function campaign(slug: string) {
  const page = readPage(slug)
  if (page?.kind !== 'campaign') return null
  const sections = storefront(page), search = readSearch(page)
  if (!sections || !search) return null
  return { sections, search, target: sections[0]?.type === 'hero' ? shoppingTarget(sections[0].content.destination) : undefined }
}

/** Answers every link under /p with a campaign page, or with a real 404 that the client shows as "Page Not Found". */
export function campaignPages(shell: () => string, site: string) {
  // A pattern without parameters, because Express answers a malformed one such as /p/% with an error.
  return Router().get(/.*/, (req, res) => {
    // People type links with capitals or a final slash. The page still names one canonical address.
    let slug = req.path.slice(1).replace(/\/$/, '')
    try { slug = decodeURIComponent(slug) } catch { /* No page has a malformed link. */ }
    slug = slug.toLowerCase()
    // Reads a repeated value as the app does.
    const lang = new URL(req.originalUrl, site).searchParams.get('lang') === 'en' ? 'en' : 'ar'
    const page = campaign(slug)
    const data = embed('published-page', { slug, page })
    res.set('Cache-Control', 'no-store')
    if (!page) return void res.status(404).send(notFound(shell(), lang, site, data))
    const { sections, search } = page
    const [first] = sections, title = search.title[lang]
    const heading = sections.some(section => section.type === 'hero') ? '' : `<h1>${text(title)}</h1>`
    const words = sections.map(section => sectionCopy(section, lang)).join('') || `<p>${link('/products', translate(lang, 'Browse products'))}</p>`
    res.send(fillShell(shell(), {
      lang, site, path: `/p/${slug}`, title, description: search.description[lang].trim(), image: site + pageImage(sections),
      head: first?.type === 'hero' ? posters(first.content).preloads : '', root: copy(heading + words) + data,
    }))
  })
}

function validDestination(d: HeroDestination, publishing: boolean) {
  if (d.type === 'category') return !!getDb().prepare('SELECT 1 FROM categories WHERE id=?').get(d.id)
  if (d.type === 'all') return true
  const house = d.type === 'house'
  const product = getDb().prepare(`SELECT slug, sku, name_ar, name_en FROM products WHERE ${house ? 'sku' : 'id'}=?`)
    .get(house ? 'MUSK-SAFFRON' : d.id) as { slug: string; sku: string; name_ar: string; name_en: string } | undefined
  // The original hero can still be used before Saffron Musk is in the catalogue.
  if (!product) return house
  if (!destinationPath(product.slug)) return false
  if (publishing && !house && !matchesChoice(d.choice, product)) return 'reselect'
  return true
}
function stamp(id: number | null, at: string | null) {
  if (!id || !at) return null
  const names = getDb().prepare('SELECT name_ar, name_en FROM users WHERE id=?').get(id) as { name_ar: string; name_en: string }
  return { ...names, id, at }
}
function summary(page: Page, published = publishedSections(page), draft = readSections(page.draft)): PageSummary {
  const sections = draft ?? published ?? (page.kind === 'home' ? originalSections() : null)
  return {
    image: sections && pageImage(visible(sections)),
    slug: page.slug, kind: page.kind, live: page.kind === 'home' || !!published, revision: page.revision, search: readSearch(page),
    updated: stamp(page.updated_by, page.updated_at), publishedBy: stamp(page.published_by, page.published_at),
  }
}
function editor(page: Page): PageEditor {
  const published = publishedSections(page), draft = readSections(page.draft)
  return { ...summary(page, published, draft), draft, published, canRestore: !!readSections(page.previous) }
}
function audit(staff: number, action: string, slug: string, revision: number) {
  // target_id is a number, so the link goes in the details.
  getDb().prepare(`INSERT INTO admin_audit (admin_id, action, target_type, target_id, details)
    VALUES (?, ?, 'page', (SELECT rowid FROM pages WHERE slug=?), ?)`).run(staff, action, slug, JSON.stringify({ slug, revision }))
}

const missing = { ok: false, error: 'Page not found' }
/** A tab that was opened before library sections existed does not send this, and crashes on one. */
const showsLibrary = (req: Request) => req.get('X-Page-Sections') === 'library'
function supported<T extends { type: string }>(req: Request, sections: T[] | null) {
  return showsLibrary(req) ? sections : sections && sections.filter(({ type }) => type !== 'library')
}
export const homepage = Router()
homepage.get('/homepage/media/:filename', serveMedia(() => readPages().flatMap(page => liveSections(page) ?? [])))
homepage.get('/homepage', (req, res) => {
  const page = readHome()
  // The search text sits beside the sections, because a tab opened before this change expects only sections in data.
  res.set('Cache-Control', 'no-store').json({ ok: true, data: supported(req, storefront(page)), search: readSearch(page) ?? homeSearch })
})
homepage.get('/pages/:slug', (req, res) => {
  const data = campaign(req.params.slug.toLowerCase())
  res.set('Cache-Control', 'no-store')
  if (!data) return void res.status(404).json(missing)
  res.json({ ok: true, data: { ...data, sections: supported(req, data.sections) } })
})

export const adminHomepage = Router()
const tooLarge = { ok: false, error: 'Shorten the page or remove sections before saving.' }
export const homepageBodyError: ErrorRequestHandler = (error, _req, res, next) => {
  if (error?.type !== 'entity.too.large') return next(error)
  res.status(413).json(tooLarge)
}
const manage = requirePermission('manage_pages_and_content')
// All pages share one media store, so keep the files that any page still uses.
adminHomepage.post('/homepage/upload', manage, receiveMedia(() =>
  readPages().flatMap(page => [page.draft, page.published, page.previous]).flatMap(s => mediaUrls(readSections(s) ?? []))))

adminHomepage.get('/pages', manage, (_req, res) => {
  res.set('Cache-Control', 'private, no-store').json({ ok: true, data: readPages().map(page => summary(page)) })
})
adminHomepage.post('/pages', manage, (req, res) => {
  const parsed = z.object({ slug: slugs, search }).strict().safeParse(req.body)
  if (!parsed.success) return void res.status(422).json({ ok: false, error: 'Invalid page' })
  const { slug } = parsed.data
  const created = getDb().transaction(() => {
    const { changes } = getDb().prepare("INSERT INTO pages (slug, kind, search) VALUES (?, 'campaign', ?) ON CONFLICT DO NOTHING")
      .run(slug, JSON.stringify(parsed.data.search))
    if (!changes) return null
    audit(req.user!.id, 'create_page', slug, 0)
    return editor(readPage(slug)!)
  }).immediate()
  if (!created) return void res.status(409).json({ ok: false, error: 'Another page uses this link' })
  res.status(201).set('Cache-Control', 'private, no-store').json({ ok: true, data: created })
})

// The homepage editor uses /homepage. The same handlers serve every page at /pages/:slug.
const at = (path = '') => [`/homepage${path}`, `/pages/:slug${path}`]
function requested({ params }: Request) { return readPage(typeof params.slug === 'string' ? params.slug : 'home') }

adminHomepage.get(at(), manage, (req, res) => {
  const page = requested(req)
  if (!page) return void res.status(404).json(missing)
  res.set('Cache-Control', 'private, no-store')
  // Check every version, because an older editor could open the draft and then lose unsaved edits when it shows another one.
  // Changes from an open editor need no check. They fail once anyone else has changed the page.
  if (!showsLibrary(req) && [page.draft, page.published, page.previous].some(json => readSections(json)?.some(s => s.type === 'library'))) {
    return void res.status(409).json({ ok: false, error: 'Refresh this tab to edit the page' })
  }
  res.json({ ok: true, data: editor(page) })
})
adminHomepage.post(at('/preview'), manage, (req, res) => {
  const parsed = command.safeParse(req.body)
  const page = requested(req)
  if (!page) return void res.status(404).json(missing)
  res.set('Cache-Control', 'private, no-store')
  if (!parsed.success || parsed.data.revision !== page.revision || !readSections(page.draft)) {
    return void res.status(409).json({ ok: false, error: 'Save this draft before previewing it' })
  }
  res.json({ ok: true, data: { token: signPagePreview(page.slug, page.revision) } })
})
adminHomepage.post(at('/preview/read'), manage, (req, res) => {
  const page = requested(req)
  if (!page) return void res.status(404).json(missing)
  const draft = readSections(page.draft)
  res.set('Cache-Control', 'private, no-store')
  if (!draft || typeof req.body?.token !== 'string' || req.body.token.length > 128 || !validPagePreview(req.body.token, page.slug, page.revision)) {
    return void res.status(410).json({ ok: false, error: 'Preview expired' })
  }
  res.json({ ok: true, data: filled(draft) })
})
adminHomepage.post('/homepage/items', manage, (req, res) => {
  const parsed = z.object({ rows: z.array(rowSource).max(sectionLimit) }).strict().safeParse(req.body)
  if (!parsed.success) return void res.status(422).json({ ok: false, error: 'Invalid section' })
  res.set('Cache-Control', 'private, no-store').json({ ok: true, data: {
    rows: parsed.data.rows.map(rowItems), reviews: reviewItems(), reviewCount: reviewCount(), books: bookItems(),
  } })
})

/** Runs one change to a page, unless someone else changed that page first. */
function change(req: Request, res: Response, revision: number, run: (page: Page, staff: number) => 'invalid' | 'changed' | { productSection: number } | void) {
  const data = getDb().transaction(() => {
    const page = requested(req)
    if (!page) return 'missing'
    if (page.revision !== revision) return 'changed'
    return run(page, req.user!.id) ?? editor(readPage(page.slug)!)
  }).immediate()
  if (data === 'missing') return void res.status(404).json(missing)
  if (data === 'changed') return void res.status(409).json({ ok: false, error: 'Page has changed' })
  if (data === 'invalid') return void res.status(422).json({ ok: false, error: 'Invalid section' })
  if ('productSection' in data) return void res.status(409).json({ ok: false, error: 'Choose the product again before publishing.', data })
  res.set('Cache-Control', 'private, no-store').json({ ok: true, data })
}

for (const action of ['draft', 'publish', 'discard', 'restore']) {
  adminHomepage.post(at(`/${action}`), manage, (req, res) => {
    const parsed = action === 'restore' || action === 'discard' ? withoutSections.safeParse(req.body) : edit.safeParse(req.body)
    if (!parsed.success) return void res.status(422).json({ ok: false, error: 'Invalid section' })
    if (parsed.data.sections && pageTooLarge(parsed.data.sections)) return void res.status(413).json(tooLarge)
    change(req, res, parsed.data.revision, (page, staff) => {
      const db = getDb()
      const { slug } = page
      const now = new Date().toISOString()
      if (action === 'discard') {
        db.prepare('UPDATE pages SET draft=NULL, updated_by=NULL, updated_at=NULL, revision=revision+1 WHERE slug=?').run(slug)
        return
      }
      const next = parsed.data.sections ?? readSections(page.previous)
      if (!next) return 'changed'
      if (!visible(next).length) return 'invalid'
      for (const [index, section] of next.entries()) {
        if (!validMedia(section) || !complete(section)) return 'invalid'
        if (action === 'restore' || !('destination' in section.content)) continue
        const valid = validDestination(section.content.destination, action === 'publish')
        if (valid === 'reselect') return { productSection: index }
        if (!valid) return 'invalid'
      }
      // Only the homepage can show video.
      if (page.kind === 'campaign' && next.some(s => s.type === 'hero' && s.content.kind === 'video')) return 'invalid'
      const content = JSON.stringify(next)
      if (action !== 'publish') {
        db.prepare('UPDATE pages SET draft=?, updated_by=?, updated_at=?, revision=revision+1 WHERE slug=?').run(content, staff, now, slug)
        return
      }
      const replaced = publishedSections(page) ?? (page.kind === 'home' ? originalSections() : null)
      db.prepare(`UPDATE pages SET published=?, published_by=?, published_at=?, previous=?, revision=revision+1,
        draft=NULL, updated_by=NULL, updated_at=NULL WHERE slug=?`).run(content, staff, now, replaced ? JSON.stringify(replaced) : page.previous, slug)
      audit(staff, page.kind === 'home' ? 'publish_homepage' : 'publish_page', slug, page.revision + 1)
    })
  })
}

// Search text has no draft. Saving it updates a published page at once.
adminHomepage.post(at('/search'), manage, (req, res) => {
  const parsed = z.object({ revision, search }).strict().safeParse(req.body)
  if (!parsed.success) return void res.status(422).json({ ok: false, error: 'Invalid search title or description' })
  change(req, res, parsed.data.revision, ({ slug, revision }, staff) => {
    getDb().prepare('UPDATE pages SET search=?, revision=revision+1 WHERE slug=?').run(JSON.stringify(parsed.data.search), slug)
    audit(staff, 'update_page_search', slug, revision + 1)
  })
})

// Only campaign pages can be unpublished, so /homepage has no such address.
adminHomepage.post('/pages/:slug/unpublish', manage, (req, res) => {
  const parsed = command.safeParse(req.body)
  if (!parsed.success) return void res.status(422).json({ ok: false, error: 'Invalid page' })
  change(req, res, parsed.data.revision, (page, staff) => {
    const { slug, kind, published, draft, revision } = page
    if (kind !== 'campaign' || !published) return 'invalid'
    // Keep the sections as the draft, so staff can publish the page again. An unfinished draft stays as it is.
    getDb().prepare(`UPDATE pages SET published=NULL, published_by=NULL, published_at=NULL, previous=published, draft=coalesce(draft, published),
      updated_by=coalesce(updated_by, ?), updated_at=coalesce(updated_at, ?), revision=revision+1 WHERE slug=?`)
      .run(draft ? null : staff, draft ? null : new Date().toISOString(), slug)
    audit(staff, 'unpublish_page', slug, revision + 1)
  })
})
