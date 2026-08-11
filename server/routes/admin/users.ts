import { Router } from 'express'
import { getDb } from '../../db/index.js'

const router = Router()

router.get('/users', (req, res) => {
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

router.patch('/users/:id/wholesale', (req, res) => {
  const db = getDb()
  const userId = Number(req.params.id)
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId)
  if (!user) {
    res.status(404).json({ ok: false, error: 'User not found' })
    return
  }
  const { is_wholesale } = req.body
  db.prepare('UPDATE users SET is_wholesale = ? WHERE id = ?').run(is_wholesale ? 1 : 0, userId)
  res.json({ ok: true, data: null })
})

router.post('/users/:id/revoke-sessions', (req, res) => {
  const db = getDb()
  const result = db.prepare('UPDATE users SET session_version = session_version + 1 WHERE id = ?').run(Number(req.params.id))
  if (result.changes === 0) {
    res.status(404).json({ ok: false, error: 'User not found' })
    return
  }
  res.json({ ok: true, data: { message: 'All sessions revoked' } })
})

export default router
