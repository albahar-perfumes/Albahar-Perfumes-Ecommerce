import { Router, type RequestHandler } from 'express'
import { z } from 'zod'
import { getDb } from '../../db/index.js'
import { auditPricing } from '../../lib/audit.js'
import { deliveryPhone } from '../../lib/refusals.js'
import { requirePermission } from '../../middleware/auth.js'

const router = Router()
const manage = requirePermission('manage_sales_and_discount_codes')
const partner = z.object({
  name: z.string().trim().min(1).max(120), notes: z.string().trim().max(2000).default(''),
  phone: z.string().max(30).transform(deliveryPhone).refine(p => /^\+[1-9]\d{7,14}$/.test(p)),
  active: z.union([z.boolean(), z.literal(0), z.literal(1)]).transform(Number).default(1),
})

router.get('/partners', manage, (_req, res) => {
  res.json({ ok: true, data: getDb().prepare('SELECT * FROM partners ORDER BY name,id').all() })
})

const save: RequestHandler = (req, res) => {
  const db = getDb()
  const read = db.prepare<[number], Record<string, unknown>>('SELECT * FROM partners WHERE id=?')
  const edit = req.method === 'PATCH'
  const result = db.transaction(() => {
    const previous = edit ? read.get(Number(req.params.id)) : null
    if (edit && !previous) return { status: 404, error: 'PARTNER_NOT_FOUND' }
    const patch = req.body ?? {}
    if (previous && (!patch.expected || Object.keys(partner.shape).some(key =>
      key in patch && previous[key] !== patch.expected[key]))) {
      return { status: 409, error: 'PARTNER_CHANGED' }
    }
    const parsed = partner.safeParse({ ...previous, ...patch })
    if (!parsed.success) return { status: 400, error: 'INVALID_PARTNER' }
    const p = parsed.data
    const id = edit ? Number(req.params.id) : Number(db.prepare('INSERT INTO partners(name,phone,notes,active) VALUES (?,?,?,?)')
      .run(p.name,p.phone,p.notes,p.active).lastInsertRowid)
    if (edit) db.prepare('UPDATE partners SET name=?,phone=?,notes=?,active=? WHERE id=?').run(p.name,p.phone,p.notes,p.active,id)
    auditPricing(req.user!.id, 'partner', id, edit ? 'update' : 'create', { name: p.name, active: p.active })
    return { status: edit ? 200 : 201, data: read.get(id) }
  }).immediate()
  if (result.error) return void res.status(result.status).json({ ok: false, error: result.error })
  res.status(result.status).json({ ok: true, data: result.data })
}
router.post('/partners', manage, save)
router.patch('/partners/:id', manage, save)

router.get('/partner-report', requirePermission('view_partner_reports'), (req, res) => {
  const range = z.object({ from: z.iso.date(), to: z.iso.date() }).refine(d => d.from <= d.to).safeParse(req.query)
  if (!range.success) return void res.status(400).json({ ok: false, error: 'INVALID_DATES' })
  // Include the whole last day in Kuwait. Completed partial refunds also have their own row.
  const rows = getDb().prepare(`SELECT p.id AS partner_id,p.name AS partner_name,o.discount_code AS code,
      count(*) AS orders, sum(round(r.subtotal*1000))/1000.0 AS sales, sum(round(r.discount*1000))/1000.0 AS discount,
      (o.payment_status='refunded' OR EXISTS(SELECT 1 FROM refund_audit a WHERE a.order_id=o.id AND a.state='completed')) AS refunded
    FROM redemptions r JOIN partners p ON p.id=r.partner_id JOIN orders o ON o.id=r.order_id
    WHERE r.voided_at IS NULL AND o.status<>'cancelled' AND r.redeemed_at>=datetime(?,'-3 hours') AND r.redeemed_at<datetime(?,'+21 hours')
    GROUP BY p.id,r.coupon_id,o.discount_code,refunded ORDER BY p.name,p.id,code,refunded`).all(range.data.from,range.data.to)
  res.json({ ok: true, data: rows })
})

export default router
