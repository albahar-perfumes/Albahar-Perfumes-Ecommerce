import { Router } from 'express'
import { requirePermission } from '../../middleware/auth.js'
import { getDb } from '../../db/index.js'

const router = Router()
const manageSales = requirePermission('manage_sales_and_discount_codes')

router.get('/coupons', manageSales, (req, res) => {
  const db = getDb()
  const page = Math.max(1, parseInt(req.query.page as string) || 1)
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 50))
  const coupons = db.prepare('SELECT * FROM coupons ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?').all(limit, (page - 1) * limit)
  const countRow = db.prepare('SELECT COUNT(*) as total FROM coupons').get() as { total: number }
  res.json({ ok: true, data: coupons, total: countRow.total, page, limit })
})

router.post('/coupons', manageSales, (req, res) => {
  const db = getDb()
  const { code, type, value, min_order, usage_limit, expires_at } = req.body
  if (!code || !type || value == null) {
    res.status(400).json({ ok: false, error: 'code, type, value required' })
    return
  }
  if (!['percentage', 'fixed'].includes(type)) {
    res.status(400).json({ ok: false, error: "type must be 'percentage' or 'fixed'" })
    return
  }
  try {
    const result = db.prepare(`INSERT INTO coupons (code, type, value, min_order, usage_limit, expires_at)
      VALUES (?, ?, ?, ?, ?, ?)`).run(
      code.toUpperCase(), type, Number(value), Number(min_order || 0),
      usage_limit ? Number(usage_limit) : null, expires_at || null,
    )
    const coupon = db.prepare('SELECT * FROM coupons WHERE id = ?').get(result.lastInsertRowid)
    res.status(201).json({ ok: true, data: coupon })
  } catch (err: unknown) {
    console.error('Failed to create coupon:', err)
    res.status(400).json({ ok: false, error: 'Failed to create coupon. Check for duplicate code or invalid data.' })
  }
})

router.patch('/coupons/:id', manageSales, (req, res) => {
  const db = getDb()
  const existing = db.prepare('SELECT * FROM coupons WHERE id = ?').get(Number(req.params.id))
  if (!existing) {
    res.status(404).json({ ok: false, error: 'Coupon not found' })
    return
  }
  const { active, code, type, value, min_order, usage_limit, expires_at } = req.body
  const fields: string[] = []
  const params: unknown[] = []
  if (active !== undefined) { fields.push('active = ?'); params.push(active ? 1 : 0) }
  if (code !== undefined) { fields.push('code = ?'); params.push(code.toUpperCase()) }
  if (type !== undefined) { fields.push('type = ?'); params.push(type) }
  if (value !== undefined) { fields.push('value = ?'); params.push(Number(value)) }
  if (min_order !== undefined) { fields.push('min_order = ?'); params.push(Number(min_order)) }
  if (usage_limit !== undefined) { fields.push('usage_limit = ?'); params.push(usage_limit ? Number(usage_limit) : null) }
  if (expires_at !== undefined) { fields.push('expires_at = ?'); params.push(expires_at || null) }
  if (fields.length === 0) { res.status(400).json({ ok: false, error: 'No fields to update' }); return }
  params.push(Number(req.params.id))
  db.prepare(`UPDATE coupons SET ${fields.join(', ')} WHERE id = ?`).run(...params)
  const coupon = db.prepare('SELECT * FROM coupons WHERE id = ?').get(Number(req.params.id))
  res.json({ ok: true, data: coupon })
})

router.delete('/coupons/:id', manageSales, (req, res) => {
  const db = getDb()
  const existing = db.prepare('SELECT * FROM coupons WHERE id = ?').get(Number(req.params.id))
  if (!existing) {
    res.status(404).json({ ok: false, error: 'Coupon not found' })
    return
  }
  if (db.prepare('SELECT 1 FROM orders WHERE coupon_id = ? LIMIT 1').get(Number(req.params.id))) {
    res.status(409).json({ ok: false, error: 'This coupon has order history. Deactivate it instead.' })
    return
  }
  db.prepare('DELETE FROM coupons WHERE id = ?').run(Number(req.params.id))
  res.json({ ok: true, data: null })
})

export default router
