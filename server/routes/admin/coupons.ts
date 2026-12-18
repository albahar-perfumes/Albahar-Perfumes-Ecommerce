import { Router, type RequestHandler } from 'express'
import { z } from 'zod'
import { requirePermission } from '../../middleware/auth.js'
import { getDb } from '../../db/index.js'
import { auditPricing } from '../../lib/audit.js'

const router = Router()
const manageSales = requirePermission('manage_sales_and_discount_codes')
const date = z.union([z.iso.datetime({ offset: true }), z.iso.date()]).transform(v => new Date(v).toISOString()).nullish()
const flag = z.union([z.literal(0), z.literal(1), z.boolean()]).transform(Number)
const schema = z.object({
  code: z.string().trim().min(1).max(60).toUpperCase(), type: z.enum(['percentage', 'fixed']),
  value: z.number().min(0.001).max(1e6), min_order: z.number().nonnegative().max(1e6).default(0),
  active: flag.default(1), usage_limit: z.int().positive().nullish(), per_customer_limit: z.int().positive().nullish(),
  applies_to_sale_items: flag.default(0), starts_at: date, expires_at: date,
  partner_id: z.int().positive().nullish(),
}).refine(c => (c.type === 'fixed' || c.value <= 100) && (!c.starts_at || !c.expires_at || c.starts_at < c.expires_at))

router.get('/coupons', manageSales, (req, res) => {
  const db = getDb()
  const page = Math.max(1, parseInt(req.query.page as string) || 1)
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 50))
  const coupons = db.prepare('SELECT * FROM coupons ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?').all(limit, (page - 1) * limit)
  const total = db.prepare('SELECT count(*) FROM coupons').pluck().get()
  res.json({ ok: true, data: coupons, total, page, limit })
})

const save: RequestHandler = (req, res) => {
  const db = getDb()
  const editing = req.method === 'PATCH'
  const read = db.prepare('SELECT * FROM coupons WHERE id=?')
  const existing = editing ? read.get(Number(req.params.id)) : null
  if (editing && !existing) return void res.status(404).json({ ok: false, error: 'COUPON_NOT_FOUND' })
  const parsed = schema.safeParse({ ...(existing ?? {}), ...req.body })
  if (!parsed.success) return void res.status(400).json({ ok: false, error: 'INVALID_CODE' })
  const c = parsed.data
  if (c.partner_id && !db.prepare('SELECT 1 FROM partners WHERE id=? AND (active=1 OR id=(SELECT partner_id FROM coupons WHERE id=?))')
    .get(c.partner_id, editing ? Number(req.params.id) : null)) return void res.status(400).json({ ok: false, error: 'INVALID_PARTNER' })
  const values = [c.code, c.type, c.value, c.min_order, c.active, c.usage_limit ?? null, c.per_customer_limit ?? null,
    c.applies_to_sale_items, c.starts_at ?? null, c.expires_at ?? null, c.partner_id ?? null]
  if (db.prepare('SELECT 1 FROM coupons WHERE code=? AND id<>?').get(c.code, editing ? Number(req.params.id) : 0)) {
    return void res.status(409).json({ ok: false, error: 'DUPLICATE_CODE' })
  }
  const id = db.transaction(() => {
    const id = editing ? Number(req.params.id) : Number(db.prepare(`INSERT INTO coupons
      (code,type,value,min_order,active,usage_limit,per_customer_limit,applies_to_sale_items,starts_at,expires_at,partner_id)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(...values).lastInsertRowid)
    if (editing) db.prepare(`UPDATE coupons SET code=?,type=?,value=?,min_order=?,active=?,usage_limit=?,
      per_customer_limit=?,applies_to_sale_items=?,starts_at=?,expires_at=?,partner_id=? WHERE id=?`).run(...values, id)
    auditPricing(req.user!.id, 'discount_code', id, editing ? 'update' : 'create', c)
    return id
  })()
  res.status(editing ? 200 : 201).json({ ok: true, data: read.get(id) })
}
router.post('/coupons', manageSales, save)
router.patch('/coupons/:id', manageSales, save)

router.delete('/coupons/:id', manageSales, (req, res) => {
  const db = getDb()
  const id = Number(req.params.id)
  if (db.prepare('SELECT 1 FROM orders WHERE coupon_id=?').get(id)) return void res.status(409).json({ ok: false, error: 'CODE_IN_USE' })
  const deleted = db.transaction(() => {
    if (!db.prepare('DELETE FROM coupons WHERE id=?').run(id).changes) return false
    auditPricing(req.user!.id, 'discount_code', id, 'delete')
    return true
  })()
  if (!deleted) return void res.status(404).json({ ok: false, error: 'COUPON_NOT_FOUND' })
  res.json({ ok: true, data: null })
})
export default router
