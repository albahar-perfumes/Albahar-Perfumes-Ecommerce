import { Router, type ErrorRequestHandler } from 'express'
import { z } from 'zod'
import { getDb } from '../db/index.js'
import { fillSections, houseHero, originalSections, pageTooLarge, questionLimit, rowLimit, sectionLimit, type HomeSection, type HomepageEditor, type HeroTarget, type HeroDestination } from '../lib/homepage.js'
import { reviewCount, reviewItems, rowItems } from '../lib/homepageItems.js'
import { catalog } from '../lib/pricing.js'
import { requirePermission } from '../middleware/auth.js'
import { signHomePreview, validHomePreview } from '../lib/token.js'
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
  z.object({ type: z.enum(['product', 'category']), id: z.number().int().positive() }).strict(),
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
const rowSource = z.object({
  source: z.enum(['chosen', 'category', 'sale']), category: z.number().int().positive().nullable(),
  ids: z.array(z.number().int().positive()).max(rowLimit).refine(ids => new Set(ids).size === ids.length),
  count: z.union([z.literal(4), z.literal(8)]),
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
])).min(1).max(sectionLimit)
const revision = z.number().int().nonnegative()
const change = z.object({ revision, sections }).strict()
const command = z.object({ revision }).strict()
const withoutSections = command.transform(({ revision }) => ({ revision, sections: null }))
const legacy = z.tuple([z.object({ type: z.literal('hero'), content: hero }).strict()])

type Page = {
  revision: number
  draft: string | null; updated_by: number | null; updated_at: string | null
  published: string | null; published_by: number | null; published_at: string | null
  previous: string | null
}
function readPage() {
  return getDb().prepare("SELECT * FROM pages WHERE slug = 'home'").get() as Page
}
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
  if (section.type !== 'hero') return true
  const h = section.content
  if (h.mobile?.poster && !h.mobile.alt) return false
  if (h.kind === 'video' ? !h.desk.video : h.desk.video || h.mobile?.video) return false
  return [h.ar, h.en].every(c => Object.values(c).every(s => /[^\s\p{Cf}]/u.test(s)))
}
function publishedSections(page: Page) {
  for (const encoded of [page.published, page.previous]) {
    const list = readSections(encoded)
    if (list?.every(s => complete(s) && validMedia(s))) return list
  }
  return null
}
function visible(list: HomeSection[]) { return list.filter(section => !section.hidden) }
function published() { return visible(publishedSections(readPage()) ?? originalSections()) }
// Read products, prices and reviews on every request. A sale can end, and a
// review can lose its approval, long after the page was published.
function filled(list: HomeSection[]) {
  return fillSections(list, rowItems, list.some(s => s.type === 'reviews' && !s.hidden) ? reviewItems() : [])
}
function storefront() { return filled(published()) }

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
  if (!row?.slug) return null
  const { slug, ...product } = row
  return { path: `/products/${encodeURIComponent(slug)}`, product }
}

function text(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

// Resolve these on each home request. Prerendered HTML can outlive a publication.
export function homepageWithPoster(html: string) {
  const sections = storefront()
  const current = sections[0]?.type === 'hero' ? sections[0].content : null
  const target = current ? shoppingTarget(current.destination) : undefined
  const snapshot = JSON.stringify({ sections, target }).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e').replaceAll('&', '\\u0026')
  const script = `<script id="published-home" type="application/json">${snapshot}</script>`
  if (!current) return html.replace('<div id="root"></div>', () => `<div id="root">${script}</div>`)
  // Uploaded paths have already passed the local WebP URL schema above.
  const { desk, shade } = current
  const mobile = current.mobile ?? desk
  const phone = mobile.poster?.url ?? '/g1/portrait.webp'
  const desktop = desk.poster?.url ?? '/g1/horizon.webp'
  const headings = (['ar', 'en'] as const).map(lang => {
    const edited = current[lang].title !== houseHero[lang].title
    return `<h1 class="home-headline" lang="${lang}"${edited || desk.poster ? ' data-edited="true"' : ''}${edited || mobile.poster ? ' data-phone-edited="true"' : ''}>${text(current[lang].title)}</h1>`
  }).join('')
  const preloads = `<link rel="preload" as="image" fetchpriority="high" media="(max-width: 660px)" href="${phone}">
    <link rel="preload" as="image" fetchpriority="high" media="(width > 660px)" href="${desktop}">`
  return html.replace('<!--published-poster-->', preloads).replace('<div id="root"></div>', () => `<div id="root">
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
    ${script}
  </div>`)
}

function validDestination(d: HeroDestination) {
  if (d.type === 'product') return !!getDb().prepare('SELECT 1 FROM products WHERE id=?').get(d.id)
  if (d.type === 'category') return !!getDb().prepare('SELECT 1 FROM categories WHERE id=?').get(d.id)
  return true
}
function stamp(id: number | null, at: string | null) {
  if (!id || !at) return null
  const names = getDb().prepare('SELECT name_ar, name_en FROM users WHERE id=?').get(id) as { name_ar: string; name_en: string }
  return { ...names, id, at }
}
function editor(page: Page): HomepageEditor {
  return {
    revision: page.revision, draft: readSections(page.draft), published: publishedSections(page),
    updated: stamp(page.updated_by, page.updated_at), publishedBy: stamp(page.published_by, page.published_at),
    canRestore: !!readSections(page.previous),
  }
}

export const homepage = Router()
homepage.get('/homepage/media/:filename', serveMedia(published))
homepage.get('/homepage', (_req, res) => {
  res.set('Cache-Control', 'no-store').json({ ok: true, data: storefront() })
})

export const adminHomepage = Router()
const tooLarge = { ok: false, error: 'Shorten the homepage or remove sections before saving.' }
export const homepageBodyError: ErrorRequestHandler = (error, _req, res, next) => {
  if (error?.type !== 'entity.too.large') return next(error)
  res.status(413).json(tooLarge)
}
const manage = requirePermission('manage_pages_and_content')
adminHomepage.post('/homepage/upload', manage, receiveMedia(() => {
  const page = readPage()
  return [page.draft, page.published, page.previous].flatMap(s => mediaUrls(readSections(s) ?? []))
}))
adminHomepage.get('/homepage', manage, (_req, res) => {
  res.set('Cache-Control', 'private, no-store').json({ ok: true, data: editor(readPage()) })
})
adminHomepage.post('/homepage/preview', manage, (req, res) => {
  const parsed = command.safeParse(req.body)
  const page = readPage()
  res.set('Cache-Control', 'private, no-store')
  if (!parsed.success || parsed.data.revision !== page.revision || !readSections(page.draft)) {
    return void res.status(409).json({ ok: false, error: 'Save this draft before previewing it' })
  }
  res.json({ ok: true, data: { token: signHomePreview(page.revision) } })
})
adminHomepage.post('/homepage/preview/read', manage, (req, res) => {
  const page = readPage()
  const draft = readSections(page.draft)
  res.set('Cache-Control', 'private, no-store')
  if (!draft || typeof req.body?.token !== 'string' || req.body.token.length > 128 || !validHomePreview(req.body.token, page.revision)) {
    return void res.status(410).json({ ok: false, error: 'Preview expired' })
  }
  res.json({ ok: true, data: filled(draft) })
})
adminHomepage.post('/homepage/items', manage, (req, res) => {
  const parsed = z.object({ rows: z.array(rowSource).max(sectionLimit * 2) }).strict().safeParse(req.body)
  if (!parsed.success) return void res.status(422).json({ ok: false, error: 'Invalid section' })
  res.set('Cache-Control', 'private, no-store').json({ ok: true, data: {
    rows: parsed.data.rows.map(rowItems), reviews: reviewItems(), reviewCount: reviewCount(),
  } })
})

for (const action of ['draft', 'publish', 'discard', 'restore']) {
  adminHomepage.post(`/homepage/${action}`, manage, (req, res) => {
    const parsed = action === 'restore' || action === 'discard' ? withoutSections.safeParse(req.body) : change.safeParse(req.body)
    if (!parsed.success) return void res.status(422).json({ ok: false, error: 'Invalid section' })
    if (parsed.data.sections && pageTooLarge(parsed.data.sections)) return void res.status(413).json(tooLarge)
    const db = getDb()
    const data = db.transaction(() => {
      const page = readPage()
      if (page.revision !== parsed.data.revision) return null
      const staff = req.user!.id
      const now = new Date().toISOString()
      if (action === 'discard') {
        db.prepare(`UPDATE pages SET draft=NULL, updated_by=NULL, updated_at=NULL, revision=revision+1 WHERE slug='home'`).run()
        return editor(readPage())
      }
      const next = parsed.data.sections ?? readSections(page.previous)
      if (!next) return null
      if (!visible(next).length || !next.every(s => validMedia(s) && complete(s) &&
        (action === 'restore' || !('destination' in s.content) || validDestination(s.content.destination)))) return 'invalid'
      const content = JSON.stringify(next)
      if (action !== 'publish') {
        db.prepare(`UPDATE pages SET draft=?, updated_by=?, updated_at=?, revision=revision+1 WHERE slug='home'`)
          .run(content, staff, now)
      } else {
        const previous = publishedSections(page) ?? originalSections()
        db.prepare(`UPDATE pages SET published=?, published_by=?, published_at=?, previous=?, revision=revision+1,
          draft=NULL, updated_by=NULL, updated_at=NULL WHERE slug='home'`).run(content, staff, now, JSON.stringify(previous))
        db.prepare(`INSERT INTO admin_audit (admin_id, action, target_type, target_id, details)
          VALUES (?, 'publish_homepage', 'page', 1, ?)`).run(staff, JSON.stringify({ revision: page.revision + 1 }))
      }
      return editor(readPage())
    }).immediate()
    if (data === 'invalid') return void res.status(422).json({ ok: false, error: 'Invalid section' })
    if (!data) return void res.status(409).json({ ok: false, error: 'Homepage has changed' })
    res.set('Cache-Control', 'private, no-store').json({ ok: true, data })
  })
}
