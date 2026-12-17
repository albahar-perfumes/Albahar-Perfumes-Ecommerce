import { Router } from 'express'
import { requirePermission } from '../../middleware/auth.js'
import { getDb } from '../../db/index.js'
import { parseOrderShipping, createOrder, validateOrderItems } from '../../lib/createOrder.js'
import { restoreStock } from '../../lib/inventory.js'
import { logAdminAction } from '../../lib/audit.js'
import { isValidTransition } from '../../lib/orderState.js'
import { enrichOrdersWithItems, orderItemsFor } from '../../lib/orders.js'

const router = Router()

const BRANCH_KEYS = ['fahad', 'qurain', 'bneid'] as const

router.get('/orders', requirePermission('view_orders'), (req, res) => {
  const db = getDb()
  const { status, q } = req.query

  let sql = `SELECT o.*, u.name_ar as user_name_ar, u.name_en as user_name_en, u.email as user_email,
    COALESCE(CASE WHEN json_valid(o.shipping_address) THEN json_extract(o.shipping_address, '$.phone') END, u.phone) AS user_phone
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
  const countRow = db.prepare(`SELECT COUNT(*) as total FROM (${sql})`).get(...params) as { total: number }
  sql += ' ORDER BY o.created_at DESC, o.id DESC LIMIT ? OFFSET ?'
  const page = Math.max(1, parseInt(req.query.page as string) || 1)
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 50))
  params.push(limit, (page - 1) * limit)
  const orders = db.prepare(sql).all(...params) as Array<Record<string, unknown> & { id: number }>
  res.json({ ok: true, data: enrichOrdersWithItems(orders, db).map((o) => parseOrderShipping(o as Record<string, unknown>)), total: countRow.total, page, limit })
})

router.get('/orders/:id', requirePermission('view_orders'), (req, res) => {
  const db = getDb()
  const order = db.prepare(`SELECT o.*, u.name_ar as user_name_ar, u.name_en as user_name_en, u.email as user_email,
    COALESCE(CASE WHEN json_valid(o.shipping_address) THEN json_extract(o.shipping_address, '$.phone') END, u.phone) AS user_phone, u.role as user_role
    FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?`).get(Number(req.params.id))
  if (!order) {
    res.status(404).json({ ok: false, error: 'Order not found' })
    return
  }
  const items = orderItemsFor(db, [Number(req.params.id)])
  res.json({ ok: true, data: parseOrderShipping({ ...(order as object), items } as Record<string, unknown>) })
})

const changeStatus = requirePermission(req => req.body?.status === 'cancelled' ? 'cancel_orders' : 'pack_and_book_courier')
router.patch('/orders/:id/status', changeStatus, (req, res) => {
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
  if (status === 'confirmed' && ['pending', 'verifying'].includes(String(existing.upi_status))) {
    res.status(400).json({ ok: false, error: 'Waiting for payment confirmation' })
    return
  }
  if (existing.delivery_id === 'reserving' || existing.delivery_status === 'retrying' || (status === 'cancelled' && existing.delivery_id && !['canceled', 'failed'].includes(String(existing.delivery_status)))) {
    res.status(409).json({ ok: false, error: 'Resolve the courier booking before changing this order' })
    return
  }
  if (!isValidTransition(String(existing.status), status)) {
    res.status(400).json({ ok: false, error: `Cannot transition from '${existing.status}' to '${status}'` })
    return
  }
  db.transaction(() => {
    db.prepare(`UPDATE orders SET status = ?,
      upi_status = CASE WHEN ? = 'cancelled' AND upi_status IN ('pending', 'verifying') THEN 'cancelled' ELSE upi_status END
      WHERE id = ?`).run(status, status, Number(req.params.id))
    if (status === 'cancelled') {
      restoreStock(Number(req.params.id))
    }
  })()
  logAdminAction((req.user!).id, `status_change:${status}`, 'order', Number(req.params.id))
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(req.params.id)) as Record<string, unknown>
  res.json({ ok: true, data: parseOrderShipping(order) })
})

const createManualOrders = requirePermission('create_manual_orders')
router.get('/orders/draft/options', createManualOrders, (_req, res) => {
  const db = getDb()
  const users = db.prepare(`SELECT id, name_en, email FROM users
    WHERE role = 'customer' AND is_wholesale = 1 ORDER BY id DESC`).all()
  const products = db.prepare('SELECT id, name_en, wholesale_price FROM products ORDER BY id DESC').all()
  const variants = db.prepare('SELECT id, product_id, name_ar, name_en FROM product_variants ORDER BY price, id').all()
  res.json({ ok: true, data: { users, products, variants } })
})

router.post('/orders/draft', createManualOrders, (req, res) => {
  const db = getDb()
  const { user_id, items, payment_terms, notes } = req.body

  if (!user_id || !items || !Array.isArray(items) || items.length === 0) {
    res.status(400).json({ ok: false, error: 'user_id and items array required' })
    return
  }
  if (!Number.isSafeInteger(user_id) || !db.prepare("SELECT 1 FROM users WHERE id = ? AND role = 'customer'").get(user_id)) {
    res.status(400).json({ ok: false, error: 'Customer required' })
    return
  }
  if (payment_terms && !['net30', 'net60'].includes(payment_terms)) {
    res.status(400).json({ ok: false, error: "payment_terms must be 'net30' or 'net60'" })
    return
  }
  const validated = validateOrderItems(items)
  if ('error' in validated) {
    res.status(400).json({ ok: false, error: validated.error })
    return
  }

  try {
    // Same order-intake module as customer checkout: variant price, variant
    // stock, and the atomic decrement all come from one implementation.
    const { orderId } = createOrder({
      userId: user_id,
      items: validated.items,
      notes,
      wholesale: true,
      paymentTerms: payment_terms || undefined,
    })
    const order = db.prepare(`
      SELECT o.*, u.name_ar as user_name_ar, u.name_en as user_name_en, u.email as user_email, u.phone as user_phone
      FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?
    `).get(orderId)
    const orderItems = orderItemsFor(db, [orderId])
    res.status(201).json({ ok: true, data: parseOrderShipping({ ...(order as object), items: orderItems } as Record<string, unknown>) })
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Draft order creation failed'
    res.status(400).json({ ok: false, error: msg })
  }
})

router.patch('/orders/:id/pay', requirePermission('record_payments_and_refunds'), (req, res) => {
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

router.patch('/orders/:id/branch', requirePermission('pack_and_book_courier'), (req, res) => {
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
