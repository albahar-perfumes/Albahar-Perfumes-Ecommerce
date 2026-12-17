import { Router, type RequestHandler } from 'express'
import { requirePermission } from '../../middleware/auth.js'
import { getDb } from '../../db/index.js'
import { auditStaff } from '../../lib/audit.js'

const router = Router()

const protectOwner: RequestHandler = (req, res, next) => {
  if (getDb().prepare("SELECT 1 FROM users WHERE id = ? AND role = 'owner'").get(Number(req.params.id))) {
    res.status(403).json({ ok: false, error: 'Forbidden' })
    return
  }
  next()
}

router.get('/users', requirePermission('manage_staff'), (req, res) => {
  const db = getDb()
  const page = Math.max(1, parseInt(req.query.page as string) || 1)
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 50))
  const users = db.prepare("SELECT id, email, name_ar, name_en, phone, role, is_wholesale, created_at FROM users ORDER BY id DESC LIMIT ? OFFSET ?").all(limit, (page - 1) * limit)
  const userList = users as Array<{ id: number } & Record<string, unknown>>
  const orderCounts = db.prepare('SELECT user_id, COUNT(*) as c FROM orders GROUP BY user_id').all() as Array<{ user_id: number; c: number }>
  const counts: Record<number, number> = {}
  for (const oc of orderCounts) counts[oc.user_id] = oc.c
  for (const u of userList) u.order_count = counts[u.id] || 0
  const countRow = db.prepare('SELECT COUNT(*) as total FROM users').get() as { total: number }
  res.json({ ok: true, data: userList, total: countRow.total, page, limit })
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
