import { Router } from 'express'
import { getDb } from '../../db/index.js'
import { parseOrderShipping } from '../../lib/createOrder.js'
import { restoreStock } from '../../lib/inventory.js'
import { cancelDelivery } from '../../lib/armada.js'
import { logAdminAction } from '../../lib/audit.js'
import { isValidTransition } from '../../lib/orderState.js'
import { enrichOrdersWithItems } from '../../lib/orders.js'

const router = Router()

const BRANCH_KEYS = ['fahad', 'qurain', 'bneid'] as const

router.get('/orders', (req, res) => {
  const db = getDb()
  const { status, q } = req.query

  let sql = `SELECT o.*, u.name_ar as user_name_ar, u.name_en as user_name_en, u.email as user_email, u.phone as user_phone
    FROM orders o JOIN users u ON u.id = o.user_id WHERE 1=1`
  const params: unknown[] = []
  if (status && status !== 'all') {
    sql += ' AND o.status = ?'
    params.push(status as string)
  }
  if (q) {
    sql += ' AND (u.name_ar LIKE ? OR u.name_en LIKE ? OR u.email LIKE ? OR CAST(o.id AS TEXT) LIKE ?)'
    const like = `%${q}%`
    params.push(like, like, like, like)
  }
  sql += ' ORDER BY o.created_at DESC LIMIT ? OFFSET ?'
  const page = Math.max(1, parseInt(req.query.page as string) || 1)
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 50))
  params.push(limit, (page - 1) * limit)
  const orders = db.prepare(sql).all(...params) as Array<Record<string, unknown> & { id: number }>
  const countRow = db.prepare('SELECT COUNT(*) as total FROM orders').get() as { total: number }
  res.json({ ok: true, data: enrichOrdersWithItems(orders, db).map((o) => parseOrderShipping(o as Record<string, unknown>)), total: countRow.total, page, limit })
})

router.get('/orders/:id', (req, res) => {
  const db = getDb()
  const order = db.prepare(`SELECT o.*, u.name_ar as user_name_ar, u.name_en as user_name_en, u.email as user_email, u.phone as user_phone, u.role as user_role
    FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?`).get(Number(req.params.id))
  if (!order) {
    res.status(404).json({ ok: false, error: 'Order not found' })
    return
  }
  const items = db.prepare(`SELECT oi.*, p.name_ar as product_name_ar, p.name_en as product_name_en, p.images
    FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ?`).all(Number(req.params.id))
  res.json({ ok: true, data: parseOrderShipping({ ...(order as object), items } as Record<string, unknown>) })
})

router.patch('/orders/:id/status', (req, res) => {
  const db = getDb()
  const { status } = req.body
  const valid = ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled']
  if (!valid.includes(status)) {
    res.status(400).json({ ok: false, error: `Invalid status. Must be one of: ${valid.join(', ')}` })
    return
  }
  const existing = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(req.params.id)) as Record<string, unknown>
  if (!existing) {
    res.status(404).json({ ok: false, error: 'Order not found' })
    return
  }
  if (!isValidTransition(String(existing.status), status)) {
    res.status(400).json({ ok: false, error: `Cannot transition from '${existing.status}' to '${status}'` })
    return
  }
  db.transaction(() => {
    db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, Number(req.params.id))
    if (status === 'cancelled') {
      restoreStock(Number(req.params.id))
    }
  })()
  logAdminAction((req.user!).id, `status_change:${status}`, 'order', Number(req.params.id))
  if (status === 'cancelled' && existing.delivery_id) {
    void cancelDelivery(String(existing.delivery_id), 'Order cancelled by admin').catch((e) => {
      console.error(`Failed to cancel Armada delivery ${existing.delivery_id}:`, e)
    })
  }
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(req.params.id)) as Record<string, unknown>
  res.json({ ok: true, data: parseOrderShipping(order) })
})

router.post('/orders/draft', (req, res) => {
  const db = getDb()
  const { user_id, items, payment_terms, notes } = req.body

  if (!user_id || !items || !Array.isArray(items) || items.length === 0) {
    res.status(400).json({ ok: false, error: 'user_id and items array required' })
    return
  }
  if (payment_terms && !['net30', 'net60'].includes(payment_terms)) {
    res.status(400).json({ ok: false, error: "payment_terms must be 'net30' or 'net60'" })
    return
  }
  for (const item of items) {
    if (typeof item.product_id !== 'number' || typeof item.quantity !== 'number' || item.quantity < 1) {
      res.status(400).json({ ok: false, error: 'Each item needs numeric product_id and quantity >= 1' })
      return
    }
  }

  const insertOrder = db.prepare(
    'INSERT INTO orders (user_id, total, discount, shipping_fee, notes, status, payment_terms, payment_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  )
  const insertItem = db.prepare(
    'INSERT INTO order_items (order_id, product_id, variant_id, quantity, unit_price) VALUES (?, ?, ?, ?, ?)'
  )

  const productIds = items.map((i) => i.product_id)
  const placeholders = productIds.map(() => '?').join(',')
  const productRows = db.prepare(`SELECT id, price, wholesale_price, stock FROM products WHERE id IN (${placeholders})`).all(...productIds) as { id: number; price: number; wholesale_price: number | null; stock: number }[]
  const productMap = new Map(productRows.map((p) => [p.id, p]))

  const txn = db.transaction(() => {
    let total = 0
    for (const item of items) {
      const product = productMap.get(item.product_id)
      if (!product) throw new Error(`Product ${item.product_id} not found`)
      if (product.stock < item.quantity) {
        throw new Error(`Insufficient stock for product ${item.product_id}`)
      }
      const unitPrice = product.wholesale_price ?? product.price
      total += unitPrice * Number(item.quantity)
    }
    const result = insertOrder.run(user_id, total, 0, 0, notes || null, 'pending', payment_terms || null, 'unpaid')
    const orderId = result.lastInsertRowid as number
    for (const item of items) {
      const product = productMap.get(item.product_id)!
      const unitPrice = product.wholesale_price ?? product.price
      insertItem.run(orderId, item.product_id, item.variant_id || null, item.quantity, unitPrice)
    }
    for (const item of items) {
      db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?').run(item.quantity, item.product_id)
    }
    return orderId
  })

  try {
    const orderId = txn()
    const order = db.prepare(`
      SELECT o.*, u.name_ar as user_name_ar, u.name_en as user_name_en, u.email as user_email, u.phone as user_phone
      FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?
    `).get(orderId)
    const orderItems = db.prepare(`
      SELECT oi.*, p.name_ar as product_name_ar, p.name_en as product_name_en
      FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ?
    `).all(orderId)
    res.status(201).json({ ok: true, data: parseOrderShipping({ ...(order as object), items: orderItems } as Record<string, unknown>) })
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Draft order creation failed'
    res.status(400).json({ ok: false, error: msg })
  }
})

router.patch('/orders/:id/pay', (req, res) => {
  const db = getDb()
  const orderId = Number(req.params.id)
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as Record<string, unknown> | undefined
  if (!order) {
    res.status(404).json({ ok: false, error: 'Order not found' })
    return
  }
  db.prepare("UPDATE orders SET payment_status = 'paid' WHERE id = ?").run(orderId)
  res.json({ ok: true, data: null })
})

router.patch('/orders/:id/branch', (req, res) => {
  const db = getDb()
  const orderId = Number(req.params.id)
  const { branch_key } = req.body as { branch_key?: string }

  if (!branch_key || !BRANCH_KEYS.includes(branch_key as typeof BRANCH_KEYS[number])) {
    res.status(400).json({ ok: false, error: 'branch_key must be fahad, qurain, or bneid' })
    return
  }

  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as Record<string, unknown> | undefined
  if (!order) {
    res.status(404).json({ ok: false, error: 'Order not found' })
    return
  }

  if (order.status !== 'confirmed') {
    res.status(400).json({ ok: false, error: 'Order must be confirmed before selecting branch' })
    return
  }

  if (order.upi_status !== 'paid') {
    res.status(400).json({ ok: false, error: 'Order must be paid before selecting branch' })
    return
  }

  if (order.delivery_id) {
    res.status(400).json({ ok: false, error: 'Delivery already dispatched' })
    return
  }

  db.prepare('UPDATE orders SET delivery_branch = ? WHERE id = ?').run(branch_key, orderId)
  res.json({ ok: true, data: { branch_key } })
})

export default router
