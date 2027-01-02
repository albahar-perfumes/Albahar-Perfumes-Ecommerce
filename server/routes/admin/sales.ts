import { Router } from 'express'
import { z } from 'zod'
import { getDb } from '../../db/index.js'
import { requirePermission } from '../../middleware/auth.js'
import { auditPricing } from '../../lib/audit.js'

const router = Router()
const manage = requirePermission('manage_sales_and_discount_codes')
const instant = z.iso.datetime({ offset: true }).transform(value => new Date(value).toISOString())
const sale = z.object({
  name: z.string().trim().min(1).max(120), type: z.enum(['percentage', 'fixed']), value: z.number().positive().max(1e6),
  starts_at: instant, ends_at: instant,
  targets: z.array(z.object({ product_id: z.int().positive(), variant_id: z.int().positive().optional() })).min(1).max(5000),
}).refine(s => s.ends_at > s.starts_at && (s.type === 'fixed' || s.value <= 100))

router.get('/sales', manage, (_req, res) => {
  const db = getDb()
  const now = new Date().toISOString()
  const sales = db.prepare(`SELECT *, CASE WHEN ends_at<=? THEN 'ended' WHEN active=0 THEN 'paused'
    WHEN starts_at>? THEN 'upcoming' ELSE 'running' END AS status FROM sales ORDER BY starts_at DESC,id DESC`).all(now, now) as { id: number }[]
  const currentTargets = `SELECT t.* FROM sale_targets t JOIN sales s ON s.id=t.sale_id
    WHERE s.type='percentage' OR EXISTS (SELECT 1 FROM prices p WHERE p.product_id=t.product_id AND p.variant_id IS t.variant_id)`
  const conflicts = db.prepare(`WITH targets AS (${currentTargets})
    SELECT DISTINCT other.name FROM sales s JOIN targets a ON a.sale_id=s.id
    JOIN targets b ON a.product_id=b.product_id
    JOIN sales other ON other.id=b.sale_id WHERE s.id=? AND s.active AND other.active AND other.id<>s.id
      AND (s.type='percentage' OR other.type='percentage' OR a.variant_id IS b.variant_id)
      AND (s.ends_at IS NULL OR other.starts_at<s.ends_at) AND (other.ends_at IS NULL OR s.starts_at<other.ends_at)`)
  const targets = db.prepare(currentTargets).all()
  const products = db.prepare(`SELECT p.id AS product_id,p.name_en,p.name_ar,p.category_id,v.id AS variant_id,
    v.name_en AS size_en,v.name_ar AS size_ar FROM products p LEFT JOIN product_variants v ON p.id=v.product_id
    ORDER BY p.name_en,p.id,v.price`).all()
  res.json({ ok: true, data: { sales: sales.map(s => ({ ...s, overlaps: conflicts.pluck().all(s.id) })), targets, products } })
})

router.post('/sales', manage, (req, res) => {
  const parsed = sale.safeParse(req.body)
  if (!parsed.success) return void res.status(400).json({ ok: false, error: 'INVALID_SALE' })
  const s = parsed.data
  const db = getDb()
  const valid = db.prepare(`SELECT 1 FROM prices WHERE product_id=? AND variant_id IS ?`)
  const product = db.prepare('SELECT 1 FROM products WHERE id=?')
  if (s.targets.some(t => s.type === 'percentage' ? t.variant_id !== undefined || !product.get(t.product_id)
    : !valid.get(t.product_id, t.variant_id ?? null))) {
    return void res.status(400).json({ ok: false, error: 'INVALID_TARGET' })
  }
  const actor = req.user!.id
  const id = db.transaction(() => {
    const id = Number(db.prepare('INSERT INTO sales(name,type,value,starts_at,ends_at,created_by) VALUES (?,?,?,?,?,?)')
      .run(s.name, s.type, s.value, s.starts_at, s.ends_at, actor).lastInsertRowid)
    const add = db.prepare('INSERT INTO sale_targets(sale_id,product_id,variant_id) VALUES (?,?,?)')
    for (const t of s.targets) add.run(id, t.product_id, t.variant_id ?? null)
    auditPricing(actor, 'sale', id, 'create', s)
    return id
  })()
  res.status(201).json({ ok: true, data: { id } })
})

router.patch('/sales/:id', manage, (req, res) => {
  const id = Number(req.params.id)
  if (typeof req.body?.active !== 'boolean') return void res.status(400).json({ ok: false, error: 'INVALID_SALE' })
  const db = getDb()
  const changed = db.transaction(() => {
    if (!db.prepare('UPDATE sales SET active=? WHERE id=?').run(Number(req.body.active), id).changes) return false
    auditPricing(req.user!.id, 'sale', id, req.body.active ? 'resume' : 'pause')
    return true
  })()
  if (!changed) return void res.status(404).json({ ok: false, error: 'SALE_NOT_FOUND' })
  res.json({ ok: true, data: null })
})

export default router
