import { Router } from 'express'
import { getDb } from '../../db/index.js'

const router = Router()

router.get('/users', (_req, res) => {
  const db = getDb()
  const users = db.prepare("SELECT id, email, name_ar, name_en, phone, role, is_wholesale, created_at FROM users ORDER BY id DESC").all()
  const userList = users as Array<{ id: number } & Record<string, unknown>>
  const orderCounts = db.prepare('SELECT user_id, COUNT(*) as c FROM orders GROUP BY user_id').all() as Array<{ user_id: number; c: number }>
  const counts: Record<number, number> = {}
  for (const oc of orderCounts) counts[oc.user_id] = oc.c
  for (const u of userList) u.order_count = counts[u.id] || 0
  res.json({ ok: true, data: userList })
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

export default router
