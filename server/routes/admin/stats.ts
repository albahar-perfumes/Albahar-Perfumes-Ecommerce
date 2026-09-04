import { Router } from 'express'
import { getDb } from '../../db/index.js'
import { EFFECTIVE_STOCK_SQL } from '../../lib/stock.js'

const router = Router()

router.get('/stats', (_req, res) => {
  const db = getDb()
  const productCount = (db.prepare('SELECT COUNT(*) as c FROM products').get() as { c: number }).c
  const orderCount = (db.prepare('SELECT COUNT(*) as c FROM orders').get() as { c: number }).c
  const userCount = (db.prepare('SELECT COUNT(*) as c FROM users WHERE role = ?').get('customer') as { c: number }).c
  const revenue = (db.prepare("SELECT COALESCE(SUM(total), 0) as s FROM orders WHERE status IN ('delivered','shipped')").get() as { s: number }).s
  const pendingOrders = (db.prepare("SELECT COUNT(*) as c FROM orders WHERE status = 'pending'").get() as { c: number }).c
  const lowStock = (db.prepare(`SELECT COUNT(*) as c FROM products WHERE ${EFFECTIVE_STOCK_SQL} < 5 AND ${EFFECTIVE_STOCK_SQL} > 0`).get() as { c: number }).c
  const outOfStock = (db.prepare(`SELECT COUNT(*) as c FROM products WHERE ${EFFECTIVE_STOCK_SQL} = 0`).get() as { c: number }).c
  res.json({ ok: true, data: { productCount, orderCount, userCount, revenue, pendingOrders, lowStock, outOfStock } })
})

export default router
