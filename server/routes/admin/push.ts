import { Router } from 'express'
import { z } from 'zod'
import { getDb } from '../../db/index.js'
import { isPushEndpoint, pushKey } from '../../lib/push.js'
import { requirePermission } from '../../middleware/auth.js'

const router = Router()
const viewOrders = requirePermission('view_orders')
const endpoint = z.string().max(2048).refine(isPushEndpoint)
const locale = z.enum(['ar', 'en'])
const bytes = (length: number) => z.base64url().refine(value => Buffer.from(value, 'base64url').length === length)
const device = z.object({ endpoint, locale, keys: z.object({ p256dh: bytes(65), auth: bytes(16) }) })
const invalid = { ok: false, error: 'Invalid notification details' }

/**
 * Tells this device whether its notifications are on for the signed-in account, and keeps their language up to date.
 * The endpoint is private, so it stays out of the address and the request log.
 */
router.post('/push/status', viewOrders, (req, res) => {
  const parsed = z.object({ endpoint: endpoint.optional(), locale }).safeParse(req.body)
  if (!parsed.success) return res.status(422).json(invalid)
  const on = !!parsed.data.endpoint && getDb().prepare('UPDATE push_subscriptions SET locale = ? WHERE endpoint = ? AND user_id = ?')
    .run(parsed.data.locale, parsed.data.endpoint, req.user!.id).changes > 0
  res.json({ ok: true, data: { key: pushKey(), on } })
})

router.put('/push', viewOrders, (req, res) => {
  const parsed = device.safeParse(req.body)
  if (!parsed.success) return res.status(422).json(invalid)
  if (!pushKey()) return res.status(503).json({ ok: false, error: 'Notifications are not set up' })
  const { endpoint, locale, keys } = parsed.data
  // A shared device belongs to whoever turned notifications on last.
  getDb().prepare(`INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, locale, device) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, locale = excluded.locale, device = excluded.device`)
    .run(req.user!.id, endpoint, keys.p256dh, keys.auth, locale, (req.get('user-agent') ?? '').slice(0, 300))
  res.json({ ok: true, data: null })
})

router.delete('/push', viewOrders, (req, res) => {
  const parsed = z.object({ endpoint }).safeParse(req.body)
  if (!parsed.success) return res.status(422).json(invalid)
  getDb().prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?').run(parsed.data.endpoint, req.user!.id)
  res.json({ ok: true, data: null })
})

export default router
