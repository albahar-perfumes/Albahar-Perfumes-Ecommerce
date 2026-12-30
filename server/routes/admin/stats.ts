import { Router } from 'express'
import { requirePermission } from '../../middleware/auth.js'
import { getDb } from '../../db/index.js'
import { OWED_SQL } from '../../lib/orderState.js'
import { LOW_SIZES_SQL } from '../../lib/stock.js'

const router = Router()

type Sum = { orders: number; total: number }

router.get('/stats', requirePermission('view_orders'), (_req, res) => {
  const db = getDb()
  // An order is first confirmed when it is created or when it leaves "placed". A failed delivery or a cancelled
  // booking confirms it again from another status, and the migration only copied older statuses.
  const today = db.prepare(`SELECT COUNT(CASE WHEN cash THEN 1 END) AS cashOrders, COALESCE(SUM(CASE WHEN cash THEN total END), 0) AS cashTotal,
      COUNT(CASE WHEN NOT cash THEN 1 END) AS onlineOrders, COALESCE(SUM(CASE WHEN NOT cash THEN total END), 0) AS onlineTotal,
      COUNT(CASE WHEN abroad THEN 1 END) AS abroadOrders, COALESCE(SUM(CASE WHEN abroad THEN total END), 0) AS abroadTotal
    FROM (SELECT o.total, o.country <> 'KW' AS abroad, o.payment_method = 'cash_on_delivery' AS cash FROM order_history h JOIN orders o ON o.id = h.order_id
      WHERE h.field = 'fulfilment' AND h.new_value = 'confirmed' AND (h.old_value IS NULL OR h.old_value = 'placed') AND h.note IS NOT 'migration'
        AND h.created_at >= datetime('now', '+3 hours', 'start of day', '-3 hours') AND o.status <> 'cancelled')`)
    .get() as { cashOrders: number; cashTotal: number; onlineOrders: number; onlineTotal: number; abroadOrders: number; abroadTotal: number }
  const settlements = db.prepare(`SELECT COUNT(*) AS orders, COALESCE(SUM(o.total), 0) AS total FROM orders o WHERE ${OWED_SQL}`).get() as Sum
  const lowSizes = db.prepare(`SELECT COALESCE(SUM(${LOW_SIZES_SQL}), 0) FROM products`).pluck().get() as number
  res.json({ ok: true, data: {
    online: { orders: today.onlineOrders, total: today.onlineTotal }, cash: { orders: today.cashOrders, total: today.cashTotal },
    international: { orders: today.abroadOrders, total: today.abroadTotal }, settlements, lowSizes,
  } })
})

export default router
