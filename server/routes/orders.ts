import { Router } from 'express'
import { getDb } from '../db/index.js'
import { requireAuth } from '../middleware/auth.js'
import { createOrder, parseOrderShipping } from '../lib/createOrder.js'
import { restoreStock } from '../lib/inventory.js'
import { enrichOrdersWithItems } from '../lib/orders.js'

const router = Router()

router.get('/', requireAuth, (req, res) => {
  const db = getDb()
  const page = Math.max(1, parseInt(req.query.page as string) || 1)
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit as string) || 20))
  const orders = db.prepare(
    'SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?'
  ).all(req.user!.id, limit, (page - 1) * limit) as Array<Record<string, unknown> & { id: number }>
  const countRow = db.prepare('SELECT COUNT(*) as total FROM orders WHERE user_id = ?').get(req.user!.id) as { total: number }

  res.json({ ok: true, data: enrichOrdersWithItems(orders, db).map((o) => parseOrderShipping(o as Record<string, unknown>)), total: countRow.total, page, limit })
})

router.get('/:id', requireAuth, (req, res) => {
  const db = getDb()
  const order = db.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user!.id) as Record<string, unknown> | undefined
  if (!order) {
    res.status(404).json({ ok: false, error: 'Order not found' })
    return
  }
  const items = db.prepare(`SELECT oi.*, p.name_ar as product_name_ar, p.name_en as product_name_en
    FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ?`).all(Number(req.params.id))
  res.json({ ok: true, data: parseOrderShipping({ ...order, items } as Record<string, unknown>) })
})

router.post('/', requireAuth, (req, res) => {
  const { items, coupon_code, notes, address_id } = req.body

  if (!items || !Array.isArray(items) || items.length === 0) {
    res.status(400).json({ ok: false, error: 'Items required' })
    return
  }

  for (const item of items) {
    if (typeof item.unit_price !== 'number' || item.unit_price < 0 ||
        typeof item.quantity !== 'number' || item.quantity < 1 ||
        typeof item.product_id !== 'number') {
      res.status(400).json({ ok: false, error: 'Invalid item data' })
      return
    }
    if (item.variant_id != null && typeof item.variant_id !== 'number') {
      res.status(400).json({ ok: false, error: 'Invalid variant_id' })
      return
    }
  }

  if (address_id != null && typeof address_id !== 'number') {
    res.status(400).json({ ok: false, error: 'Invalid address_id' })
    return
  }

  let orderId: number
  try {
    orderId = createOrder({
      userId: req.user!.id,
      items,
      couponCode: coupon_code,
      notes,
      addressId: address_id,
    }).orderId
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Order creation failed'
    res.status(400).json({ ok: false, error: msg })
    return
  }

  const db = getDb()
  const order = db.prepare(`
    SELECT o.*, u.name_ar as user_name_ar, u.name_en as user_name_en, u.email as user_email
    FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?
  `).get(orderId) as Record<string, unknown>

  const orderItems = db.prepare(`
    SELECT oi.*, p.name_ar as product_name_ar, p.name_en as product_name_en
    FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ?
  `).all(orderId)

  res.status(201).json({ ok: true, data: parseOrderShipping({ ...order, items: orderItems }) })
})

router.patch('/:id/cancel', requireAuth, (req, res) => {
  const db = getDb()
  const order = db.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user!.id) as Record<string, unknown> | undefined
  if (!order) {
    res.status(404).json({ ok: false, error: 'Order not found' })
    return
  }
  if (order.status !== 'pending') {
    res.status(400).json({ ok: false, error: 'Only pending orders can be cancelled' })
    return
  }
  const txn = db.transaction(() => {
    const updated = db.prepare("UPDATE orders SET status = 'cancelled' WHERE id = ? AND status = 'pending'").run(order.id)
    if (updated.changes === 0) return
    restoreStock(order.id as number)
  })
  txn()
  res.json({ ok: true, data: null })
})

export default router
