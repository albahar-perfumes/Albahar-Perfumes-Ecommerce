import { Router } from 'express'
import { z } from 'zod'
import { getDb } from '../db/index.js'
import { categoryPath, defaultMenu, publicSlug, storePages, type MenuLink, type MenuTree } from '../lib/menu.js'
import { requirePermission } from '../middleware/auth.js'

const label = z.string().trim().min(1).max(90).regex(/[^\s\p{Cf}]/u)
const link = z.object({ ar: label, en: label, url: z.string().max(512) }).strict()
const group = z.object({ ar: label, en: label, items: z.array(link).max(100) }).strict()
const tree = z.object({ header: z.array(group).length(1), mega: z.array(group).max(20), footer: z.array(group).max(20) }).strict() satisfies z.ZodType<MenuTree>
const change = z.object({ revision: z.number().int().nonnegative(), menu: tree }).strict()

function destinations() {
  const db = getDb()
  const departments = db.prepare(`SELECT name_ar ar, name_en en, slug FROM categories
    WHERE slug != 'services' ORDER BY id`).all() as { ar: string; en: string; slug: string }[]
  const links = departments.map(({ ar, en, slug }) => ({ ar, en, url: `/products?${new URLSearchParams({ category_slug: slug })}` }))
    .filter(page => categoryPath.test(page.url) && page.url.length <= 512)
  const pages = db.prepare(`SELECT name_ar ar, name_en en, '/products/' || slug url FROM products WHERE lower(slug) != 'featured'
    UNION ALL SELECT title_ar, title_en, '/blog/' || slug FROM blog_posts WHERE published = 1`).all() as MenuLink[]
  // Product and article pages pass their route parameter on to the API as one path segment.
  const publicPages = pages.filter(p => publicSlug.test(p.url) && p.url.length <= 512)
  const gift = db.prepare("SELECT '/products/' || slug FROM products WHERE sku = 'PERF-DISCOVERY'").pluck().get()
  const discovery = publicPages.findIndex(p => p.url === gift)
  if (!departments.some(c => c.slug === 'gifts') && discovery >= 0) {
    const [page] = publicPages.splice(discovery, 1)
    links.push({ ar: 'الهدايا', en: 'Gifts', url: page.url })
  }
  return { departments: links, pages: [...storePages, ...links, ...publicPages] }
}

// Check only the published links on storefront requests, without loading the entire catalogue.
function pageExists() {
  const db = getDb()
  const category = db.prepare("SELECT 1 FROM categories WHERE slug = ? AND slug != 'services'")
  const product = db.prepare("SELECT 1 FROM products WHERE slug = ? AND lower(slug) != 'featured'")
  const post = db.prepare('SELECT 1 FROM blog_posts WHERE slug = ? AND published = 1')
  return ({ url }: MenuLink) => {
    if (storePages.some(page => page.url === url)) return true
    if (categoryPath.test(url)) {
      const params = new URLSearchParams(url.split('?')[1])
      return url === `/products?${params}` && !!category.get(params.get('category_slug'))
    }
    const match = publicSlug.exec(url)
    return !!match && !!(match[1] === 'blog' ? post : product).get(match[2])
  }
}

function readMenu() {
  const value = getDb().prepare("SELECT value FROM store_settings WHERE key = 'menu'").pluck().get()
  if (typeof value !== 'string') return null
  try { return change.safeParse(JSON.parse(value)).data ?? null } catch { return null }
}

export const menu = Router()
menu.get('/menu', (_req, res) => {
  const data = readMenu()?.menu ?? null
  if (data) {
    // A category or product may have disappeared since publication. Retain it in the editor for repair.
    const exists = pageExists()
    for (const groups of Object.values(data)) {
      for (const group of groups) group.items = group.items.filter(exists)
    }
  }
  res.set('Cache-Control', 'no-store').json({ ok: true, data })
})

const manage = requirePermission('manage_pages_and_content')
export const adminMenu = Router()
adminMenu.get('/menu', manage, (_req, res) => {
  const { pages, departments } = destinations()
  const saved = readMenu() ?? { revision: 0, menu: defaultMenu(departments) }
  res.set('Cache-Control', 'no-store').json({ ok: true, data: { ...saved, pages } })
})
adminMenu.put('/menu', manage, (req, res) => {
  const parsed = change.safeParse(req.body)
  if (!parsed.success) return void res.status(400).json({ ok: false, error: 'Invalid menu' })
  const db = getDb()
  const saved = { ...parsed.data, revision: parsed.data.revision + 1 }
  const status = db.transaction(() => {
    if ((readMenu()?.revision ?? 0) !== parsed.data.revision) return 409
    const exists = pageExists()
    for (const groups of Object.values(saved.menu)) {
      if (groups.some(group => !group.items.every(exists))) return 400
    }
    db.prepare(`INSERT INTO store_settings (key, value) VALUES ('menu', ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(JSON.stringify(saved))
    db.prepare(`INSERT INTO admin_audit (admin_id, action, target_type, target_id, details)
      VALUES (?, 'edit_menu', 'store_settings', 1, ?)`).run(req.user!.id, JSON.stringify({ revision: saved.revision }))
    return 200
  }).immediate()
  if (status !== 200) return void res.status(status).json({ ok: false, error: status === 409 ? 'Menu changed' : 'Unknown store page' })
  res.json({ ok: true, data: saved })
})
