import { Router } from 'express'
import { z } from 'zod'
import { getDb } from '../db/index.js'
import { houseHero, type HomeHero, type HomepageEditor, type HeroTarget } from '../lib/homepage.js'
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
const crop = z.object({ poster: photo.nullable(), video: video.nullable(), x: percent, y: percent }).strict()
const destination = z.union([
  z.object({ type: z.literal('house') }).strict(), z.object({ type: z.literal('all') }).strict(),
  z.object({ type: z.enum(['product', 'category']), id: z.number().int().positive() }).strict(),
])
const hero = z.object({
  kind: z.enum(['still', 'video']), ar: caption, en: caption, destination,
  desk: crop, mobile: crop.nullable(), shade: z.number().int().min(66).max(96),
}).strict()
const revision = z.number().int().nonnegative()
const change = z.object({ revision, hero }).strict()
const command = z.object({ revision }).strict()
const sections = z.tuple([z.object({ type: z.literal('hero'), content: hero })])
const serialize = (content: HomeHero) => JSON.stringify([{ type: 'hero', content }])

type Page = {
  revision: number
  draft: string | null; updated_by: number | null; updated_at: string | null
  published: string | null; published_by: number | null; published_at: string | null
  previous: string | null
}
function readPage() {
  return getDb().prepare("SELECT * FROM pages WHERE slug = 'home'").get() as Page
}
function readHero(json: string | null): HomeHero | null {
  if (!json) return null
  try { return sections.safeParse(JSON.parse(json)).data?.[0].content ?? null }
  catch { return null }
}
function complete(h: HomeHero) {
  if (h.kind === 'video' ? !h.desk.video : h.desk.video || h.mobile?.video) return false
  return (!h.mobile || !!h.mobile.poster === !!h.desk.poster) && [h.ar, h.en].every(c => Object.values(c).every(s => s.trim()))
}
function publishedHero(page: Page) {
  for (const encoded of [page.published, page.previous]) {
    const h = readHero(encoded)
    if (h && complete(h) && validMedia(h)) return h
  }
  return null
}

function shoppingTarget({ destination }: HomeHero): HeroTarget | null {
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
  const current = publishedHero(readPage()) ?? houseHero
  const target = shoppingTarget(current)
  // Uploaded paths have already passed the local WebP URL schema above.
  const { desk, shade } = current
  const mobile = current.mobile ?? desk
  const phone = mobile.poster?.url ?? '/g1/portrait.webp'
  const desktop = desk.poster?.url ?? '/g1/horizon.webp'
  const headings = (['ar', 'en'] as const).map(lang => {
    const edited = desk.poster || current[lang].title !== houseHero[lang].title
    return `<h1 class="home-headline" lang="${lang}"${edited ? ' data-edited="true"' : ''}>${text(current[lang].title)}</h1>`
  }).join('')
  // Keep staff copy out of HTML markup, including closing tags and replacement patterns.
  const snapshot = JSON.stringify({ hero: current, target }).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e').replaceAll('&', '\\u0026')
  const preloads = `<link rel="preload" as="image" fetchpriority="high" media="(max-width: 660px)" href="${phone}">
    <link rel="preload" as="image" fetchpriority="high" media="(width > 660px)" href="${desktop}">`
  return html.replace('<!--published-poster-->', preloads).replace('<div id="root"></div>', () => `<div id="root">
    <main class="home-page">
    <section class="home-hero home-opening" data-house="${!desk.poster}"
      style="--home-focus:${desk.x}% ${desk.y}%;--phone-focus:${mobile.x}% ${mobile.y}%;--home-shade:${shade / 100};--home-tint:${(shade - 66) / 100}">
      <div class="home-scene" aria-hidden="true"><picture>
        <source media="(max-width: 660px)" srcset="${phone}">
        <img src="${desktop}" alt="" width="4400" height="1000" fetchpriority="high">
      </picture></div>
      <div class="home-caption">
        ${headings}
        <div class="home-action"><a id="opening-link" class="home-primary" href="${target?.path ?? '/products'}">
          <span lang="ar">${text(target ? current.ar.cta : 'تصفح المنتجات')}</span><span lang="en">${text(target ? current.en.cta : 'Browse products')}</span>
        </a></div>
      </div>
    </section>
    </main>
    <script id="published-home" type="application/json">${snapshot}</script>
  </div>`)
}

function validDestination({ destination: d }: HomeHero) {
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
    revision: page.revision, draft: readHero(page.draft), published: publishedHero(page),
    updated: stamp(page.updated_by, page.updated_at), publishedBy: stamp(page.published_by, page.published_at),
    canRestore: !!readHero(page.previous),
  }
}

export const homepage = Router()
homepage.get('/homepage/media/:filename', serveMedia(() => publishedHero(readPage())))
homepage.get('/homepage', (_req, res) => {
  res.set('Cache-Control', 'no-store').json({ ok: true, data: publishedHero(readPage()) })
})

export const adminHomepage = Router()
const manage = requirePermission('manage_pages_and_content')
adminHomepage.post('/homepage/upload', manage, receiveMedia(() => {
  const page = readPage()
  return [page.draft, page.published, page.previous].flatMap(s => mediaUrls(readHero(s)))
}))
adminHomepage.get('/homepage', manage, (_req, res) => {
  res.set('Cache-Control', 'private, no-store').json({ ok: true, data: editor(readPage()) })
})
adminHomepage.post('/homepage/preview', manage, (req, res) => {
  const parsed = command.safeParse(req.body)
  const page = readPage()
  res.set('Cache-Control', 'private, no-store')
  if (!parsed.success || parsed.data.revision !== page.revision || !readHero(page.draft)) {
    return void res.status(409).json({ ok: false, error: 'Save this draft before previewing it' })
  }
  res.json({ ok: true, data: { token: signHomePreview(page.revision) } })
})
adminHomepage.post('/homepage/preview/read', manage, (req, res) => {
  const page = readPage()
  const draft = readHero(page.draft)
  res.set('Cache-Control', 'private, no-store')
  if (!draft || typeof req.body?.token !== 'string' || req.body.token.length > 128 || !validHomePreview(req.body.token, page.revision)) {
    return void res.status(410).json({ ok: false, error: 'Preview expired' })
  }
  res.json({ ok: true, data: draft })
})

for (const action of ['draft', 'publish', 'discard', 'restore']) {
  adminHomepage.post(`/homepage/${action}`, manage, (req, res) => {
    const parsed = action === 'restore' || action === 'discard' ? command.safeParse(req.body) : change.safeParse(req.body)
    if (!parsed.success) return void res.status(422).json({ ok: false, error: 'Invalid hero' })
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
      const next = 'hero' in parsed.data ? hero.parse(parsed.data.hero) : readHero(page.previous)
      if (!next) return null
      if (!validMedia(next) || (action !== 'restore' && !validDestination(next)) || (action === 'publish' && !complete(next))) return 'invalid'
      const content = serialize(next)
      if (action !== 'publish') {
        db.prepare(`UPDATE pages SET draft=?, updated_by=?, updated_at=?, revision=revision+1 WHERE slug='home'`)
          .run(content, staff, now)
      } else {
        const previous = publishedHero(page) ?? houseHero
        db.prepare(`UPDATE pages SET published=?, published_by=?, published_at=?, previous=?, revision=revision+1,
          draft=NULL, updated_by=NULL, updated_at=NULL WHERE slug='home'`).run(content, staff, now, serialize(previous))
        db.prepare(`INSERT INTO admin_audit (admin_id, action, target_type, target_id, details)
          VALUES (?, 'publish_homepage', 'page', 1, ?)`).run(staff, JSON.stringify({ revision: page.revision + 1 }))
      }
      return editor(readPage())
    }).immediate()
    if (data === 'invalid') return void res.status(422).json({ ok: false, error: 'Invalid hero' })
    if (!data) return void res.status(409).json({ ok: false, error: 'Homepage has changed' })
    res.set('Cache-Control', 'private, no-store').json({ ok: true, data })
  })
}
