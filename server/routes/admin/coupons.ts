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

function conflicts(current: Record<string, unknown>, expected: unknown, patch?: Record<string, unknown>) {
  if (!expected || typeof expected !== 'object') return true
  const changed = (key: string) => current[key] !== (expected as Record<string, unknown>)[key]
  // Delete and Activate affect the whole offer. Deactivate can stop the same code even if its terms changed.
  const fields = Object.keys(schema.shape)
  if (!patch || patch.active === 1 || patch.active === true) return fields.some(changed)
  // An inactive draft must not change a newly live offer. Edits after deactivation leave it inactive.
  if (current.active === 1 && changed('active')) return true
  if ('active' in patch && changed('code')) return true
  // The value means either KWD or percent. A change to either needs both originals.
  const discount = 'type' in patch || 'value' in patch
  return fields.some(key => (key in patch || (discount && (key === 'type' || key === 'value'))) && changed(key))
}

const save: RequestHandler = (req, res) => {
  const db = getDb()
  const editing = req.method === 'PATCH'
  const read = db.prepare<[number], Record<string, unknown>>('SELECT * FROM coupons WHERE id=?')
  const result = db.transaction(() => {
    const existing = editing ? read.get(Number(req.params.id)) : null
    if (editing && !existing) return { status: 404, error: 'COUPON_NOT_FOUND' }
    if (existing && conflicts(existing, req.body?.expected, req.body)) return { status: 409, error: 'COUPON_CHANGED' }
    const parsed = schema.safeParse({ ...existing, ...req.body })
    if (!parsed.success) return { status: 400, error: 'INVALID_CODE' }
    const c = parsed.data
    if (c.partner_id && !db.prepare('SELECT 1 FROM partners WHERE id=? AND (active=1 OR id=(SELECT partner_id FROM coupons WHERE id=?))')
      .get(c.partner_id, editing ? Number(req.params.id) : null)) return { status: 400, error: 'INVALID_PARTNER' }
    const values = [c.code, c.type, c.value, c.min_order, c.active, c.usage_limit ?? null, c.per_customer_limit ?? null,
      c.applies_to_sale_items, c.starts_at ?? null, c.expires_at ?? null, c.partner_id ?? null]
    if (db.prepare('SELECT 1 FROM coupons WHERE code=? AND id<>?').get(c.code, editing ? Number(req.params.id) : 0)) {
      return { status: 409, error: 'DUPLICATE_CODE' }
    }
    const id = editing ? Number(req.params.id) : Number(db.prepare(`INSERT INTO coupons
      (code,type,value,min_order,active,usage_limit,per_customer_limit,applies_to_sale_items,starts_at,expires_at,partner_id)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(...values).lastInsertRowid)
    if (editing) db.prepare(`UPDATE coupons SET code=?,type=?,value=?,min_order=?,active=?,usage_limit=?,
      per_customer_limit=?,applies_to_sale_items=?,starts_at=?,expires_at=?,partner_id=? WHERE id=?`).run(...values, id)
    auditPricing(req.user!.id, 'discount_code', id, editing ? 'update' : 'create', c)
    return { status: editing ? 200 : 201, data: read.get(id) }
  }).immediate()
  if (result.error) return void res.status(result.status).json({ ok: false, error: result.error })
  res.status(result.status).json({ ok: true, data: result.data })
}
router.post('/coupons', manageSales, save)
router.patch('/coupons/:id', manageSales, save)

router.delete('/coupons/:id', manageSales, (req, res) => {
  const db = getDb()
  const id = Number(req.params.id)
  const error = db.transaction(() => {
    const current = db.prepare<[number], Record<string, unknown>>('SELECT * FROM coupons WHERE id=?').get(id)
    if (!current) return 'COUPON_NOT_FOUND'
    if (db.prepare('SELECT 1 FROM orders WHERE coupon_id=?').get(id)) return 'CODE_IN_USE'
    if (conflicts(current, req.body?.expected)) return 'COUPON_CHANGED'
    db.prepare('DELETE FROM coupons WHERE id=?').run(id)
    auditPricing(req.user!.id, 'discount_code', id, 'delete')
  }).immediate()
  if (error) return void res.status(error === 'COUPON_NOT_FOUND' ? 404 : 409).json({ ok: false, error })
  res.json({ ok: true, data: null })
})
export default router
