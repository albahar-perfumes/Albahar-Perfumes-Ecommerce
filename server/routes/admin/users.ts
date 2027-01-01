import { Router, type RequestHandler } from 'express'
import { requirePermission } from '../../middleware/auth.js'
import { getDb } from '../../db/index.js'
import { auditStaff } from '../../lib/audit.js'
import { deliveryPhone, orderPhone, phoneDigits, validPhone } from '../../lib/refusals.js'

const router = Router()

// Guests give a phone number for the order only, so fall back to their latest one.
const customer = `SELECT u.id, u.email, u.name_ar, u.name_en, u.is_wholesale, (SELECT COUNT(*) FROM orders WHERE user_id = u.id) AS order_count,
  coalesce(nullif(u.phone, ''), (SELECT ${orderPhone} FROM orders o WHERE o.user_id = u.id ORDER BY o.id DESC LIMIT 1)) AS phone
  FROM users u WHERE u.role = 'customer'`

function withPhone<T extends { phone: string | null }>(row: T) {
  const phone = deliveryPhone(row.phone)
  return { ...row, phone: validPhone(phone) ? phone : null }
}

const protectOwner: RequestHandler = (req, res, next) => {
  if (getDb().prepare("SELECT 1 FROM users WHERE id = ? AND role = 'owner'").get(Number(req.params.id))) {
    res.status(403).json({ ok: false, error: 'Forbidden' })
    return
  }
  next()
}

router.get('/customers', requirePermission('view_orders'), (req, res) => {
  const db = getDb()
  const page = Math.max(1, parseInt(req.query.page as string) || 1)
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 50))
  // Access logs keep the address, so the name or phone number arrives in a header.
  let q: string
  try {
    q = decodeURIComponent(req.get('x-customer-search') ?? '').trim()
  } catch {
    return void res.status(400).json({ ok: false, error: 'Invalid search' })
  }
  let sql = "SELECT u.id FROM users u WHERE u.role = 'customer'"
  const params: string[] = []
  if (q) {
    sql += " AND (instr(lower(coalesce(u.name_ar, '') || ' ' || coalesce(u.name_en, '') || ' ' || u.email), lower(?)) > 0"
    params.push(q)
    // Numbers in a name or an email address are not a phone number.
    const typed = /\p{L}|@/u.test(q) ? '' : phoneDigits(q)
    // Only a number longer than a Kuwaiti one can start with the international prefix. A shorter one is part of a number.
    const digits = typed.length > 8 ? typed.replace(/^00/, '') : typed
    if (digits) {
      db.function('delivery_phone', { deterministic: true }, deliveryPhone)
      sql += ` OR instr(delivery_phone(u.phone), ?) > 0
        OR EXISTS(SELECT 1 FROM orders o WHERE o.user_id = u.id AND instr(delivery_phone(${orderPhone}), ?) > 0)`
      params.push(digits, digits)
    }
    sql += ')'
  }
  // Find every match once, then read only this page in full.
  const ids = db.prepare(`${sql} ORDER BY u.id DESC`).pluck().all(...params)
  const customers = db.prepare(`${customer} AND u.id IN (SELECT value FROM json_each(?)) ORDER BY u.id DESC`)
    .all(JSON.stringify(ids.slice((page - 1) * limit, page * limit))) as { phone: string | null }[]
  res.json({ ok: true, data: customers.map(withPhone), total: ids.length, page, limit })
})

router.get('/customers/:id', requirePermission('view_orders'), (req, res) => {
  const db = getDb()
  const found = db.prepare(`${customer} AND u.id = ?`).get(Number(req.params.id)) as { phone: string | null } | undefined
  if (!found) return void res.status(404).json({ ok: false, error: 'Customer not found' })
  const orders = db.prepare('SELECT id, created_at, status, payment_method, payment_status, total FROM orders WHERE user_id = ? ORDER BY created_at DESC, id DESC')
    .all(Number(req.params.id))
  res.json({ ok: true, data: { ...withPhone(found), orders } })
})

router.patch('/users/:id/wholesale', requirePermission('edit_wholesale_prices'), protectOwner, (req, res) => {
  const db = getDb()
  const userId = Number(req.params.id)
  const { is_wholesale } = req.body
  const result = db.prepare("UPDATE users SET is_wholesale = ? WHERE id = ? AND role = 'customer'").run(is_wholesale ? 1 : 0, userId)
  if (result.changes === 0) {
    res.status(404).json({ ok: false, error: 'User not found' })
    return
  }
  res.json({ ok: true, data: null })
})

router.post('/users/:id/revoke-sessions', requirePermission('manage_staff'), protectOwner, (req, res) => {
  const db = getDb()
  const id = Number(req.params.id)
  const updated = db.transaction(() => {
    const row = db.prepare('UPDATE users SET session_version = session_version + 1 WHERE id = ? RETURNING role').get(id) as { role: string } | undefined
    if (row?.role === 'staff') auditStaff(req.user!.id, id, 'staff_revoke_sessions')
    return row
  })()
  if (!updated) {
    res.status(404).json({ ok: false, error: 'User not found' })
    return
  }
  res.json({ ok: true, data: { message: 'All sessions revoked' } })
})

export default router
