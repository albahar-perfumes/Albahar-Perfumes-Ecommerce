import { Router } from 'express'
import { requirePermission } from '../../middleware/auth.js'
import { getDb } from '../../db/index.js'
import { EFFECTIVE_STOCK_SQL } from '../../lib/stock.js'

const router = Router()

router.get('/stats', requirePermission('view_orders'), (_req, res) => {
  const db = getDb()
  const productCount = (db.prepare('SELECT COUNT(*) as c FROM products').get() as { c: number }).c
  const orderCount = (db.prepare('SELECT COUNT(*) as c FROM orders').get() as { c: number }).c
  const userCount = (db.prepare('SELECT COUNT(*) as c FROM users WHERE role = ?').get('customer') as { c: number }).c
  const { revenue, averageOrderValue } = db.prepare(`SELECT COALESCE(SUM(total), 0) AS revenue, AVG(total) AS averageOrderValue
    FROM orders WHERE status IN ('delivered','dispatched')`).get() as { revenue: number; averageOrderValue: number | null }
  const pendingOrders = (db.prepare("SELECT COUNT(*) as c FROM orders WHERE status = 'placed'").get() as { c: number }).c
  const lowStock = (db.prepare(`SELECT COUNT(*) as c FROM products WHERE ${EFFECTIVE_STOCK_SQL} < 5 AND ${EFFECTIVE_STOCK_SQL} > 0`).get() as { c: number }).c
  const outOfStock = (db.prepare(`SELECT COUNT(*) as c FROM products WHERE ${EFFECTIVE_STOCK_SQL} = 0`).get() as { c: number }).c
  res.json({ ok: true, data: { productCount, orderCount, userCount, revenue, averageOrderValue, pendingOrders, lowStock, outOfStock } })
})

export default router
