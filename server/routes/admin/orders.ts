import { Router } from 'express'
import { z } from 'zod'
import { requirePermission } from '../../middleware/auth.js'
import { getDb } from '../../db/index.js'
import { sendInvoice } from '../../lib/invoice.js'
import { staffInvoiceLink } from '../../lib/invoiceLinks.js'
import { sendInvoiceEmail } from '../../lib/email.js'
import { parseOrderShipping, createOrder, validateOrderItems } from '../../lib/createOrder.js'
import { cancelOrder } from '../../lib/cancelOrder.js'
import { changeOrder, historyFor, isFulfilment, isValidTransition, receiveSettlements, record } from '../../lib/orderState.js'
import { enrichOrdersWithItems, orderItemsFor } from '../../lib/orders.js'
import { blockedPhones, deliveryPhone, orderPhone, updateRefusals } from '../../lib/refusals.js'
import { receiveReturn, returnRequest } from '../../lib/returns.js'
import { recordRefund, refundableBalance, refundRequest } from '../../lib/refunds.js'

const router = Router()

function adminOrders(orders: Array<Record<string, unknown> & { id: number }>) {
  const history = historyFor(orders.map(o => o.id))
  const blocked = blockedPhones(orders.map(o => deliveryPhone(o.user_phone)))
  return enrichOrdersWithItems(orders, getDb()).map(o => parseOrderShipping({
    ...o, history: history.get(Number(o.id)) ?? [], cash_blocked: blocked.has(deliveryPhone(o.user_phone)),
  }))
}

router.get('/orders', requirePermission('view_orders'), (req, res) => {
  const db = getDb()
  const { q } = req.query

  let sql = `SELECT o.*, u.name_ar as user_name_ar, u.name_en as user_name_en, u.email as user_email,
    ${orderPhone} AS user_phone, ${refundableBalance} AS refundable_fils
    FROM orders o JOIN users u ON u.id = o.user_id WHERE 1=1`
  const params: unknown[] = []
  for (const field of ['status', 'payment_method', 'payment_status', 'settlement_status']) {
    const value = req.query[field]
    if (typeof value !== 'string' || !value || value === 'all') continue
    sql += ` AND o.${field} = ?`
    params.push(value)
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
  const data = adminOrders(orders)
  res.json({ ok: true, data, total: countRow.total, page, limit })
})

router.get('/orders/:id/invoice', requirePermission('view_orders'), (req, res) => sendInvoice(res, Number(req.params.id)))

router.post('/orders/:id/invoice-link', requirePermission('view_orders'), (req, res) => {
  const link = staffInvoiceLink(Number(req.params.id))
  if (!link) return void res.status(404).json({ ok: false, error: 'Order not found' })
  res.set('Cache-Control', 'private, no-store').json({ ok: true, data: { url: link.url } })
})

router.post('/orders/:id/invoice-email', requirePermission('view_orders'), async (req, res) => {
  const id = Number(req.params.id)
  const link = staffInvoiceLink(id)
  if (!link) return void res.status(404).json({ ok: false, error: 'Order not found' })
  if (!link.email || !z.email().safeParse(link.email).success) return void res.status(422).json({ ok: false, error: 'Invalid email' })
  if (!await sendInvoiceEmail(link.email, id, link.url, link.locale)) {
    return void res.status(502).json({ ok: false, error: 'Could not confirm invoice email' })
  }
  record(id, 'invoice', null, 'email', { staffId: req.user!.id })
  res.json({ ok: true, data: null })
})

router.post('/orders/:id/invoice-whatsapp', requirePermission('view_orders'), (req, res) => {
  const id = Number(req.params.id)
  const link = staffInvoiceLink(id)
  if (!link) return void res.status(404).json({ ok: false, error: 'Order not found' })
  const { url, phone, locale } = link
  if (!/^[1-9]\d{7,14}$/.test(phone)) return void res.status(422).json({ ok: false, error: 'Invalid phone' })
  record(id, 'invoice', null, 'whatsapp', { staffId: req.user!.id })
  res.set('Cache-Control', 'private, no-store').json({ ok: true, data: { url, phone, locale } })
})

router.get('/orders/:id', requirePermission('view_orders'), (req, res) => {
  const db = getDb()
  const order = db.prepare(`SELECT o.*, u.name_ar as user_name_ar, u.name_en as user_name_en, u.email as user_email,
    ${orderPhone} AS user_phone, ${refundableBalance} AS refundable_fils, u.role as user_role
    FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?`).get(Number(req.params.id)) as Record<string, unknown> & { id: number } | undefined
  if (!order) {
    res.status(404).json({ ok: false, error: 'Order not found' })
    return
  }
  res.json({ ok: true, data: adminOrders([order])[0] })
})

const settlementRequest = z.object({
  order_ids: z.array(z.number().int().positive()).min(1).max(100),
  received_on: z.iso.date().refine(date => date <= new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kuwait' })),
}).strict()

router.post('/orders/settlements', requirePermission('mark_settlements_received'), (req, res) => {
  const parsed = settlementRequest.safeParse(req.body)
  if (!parsed.success) return void res.status(400).json({ ok: false, error: 'Invalid settlement' })
  if (!receiveSettlements(parsed.data.order_ids, parsed.data.received_on, req.user!.id)) {
    return void res.status(409).json({ ok: false, error: 'Check the order dates and pending settlements' })
  }
  res.json({ ok: true, data: null })
})

router.post('/orders/:id/refusal', requirePermission('pack_and_book_courier'), (req, res) => {
  if (!updateRefusals(Number(req.params.id), req.user!.id, 'refuse')) {
    return void res.status(409).json({ ok: false, error: 'Cannot record this refusal' })
  }
  res.json({ ok: true, data: null })
})

router.post('/orders/:id/clear-cash-block', requirePermission('record_payments_and_refunds'), (req, res) => {
  if (!updateRefusals(Number(req.params.id), req.user!.id, 'clear')) {
    return void res.status(409).json({ ok: false, error: 'No cash block for this number' })
  }
  res.json({ ok: true, data: null })
})

router.post('/orders/:id/returns', requirePermission('record_payments_and_refunds'), (req, res) => {
  const parsed = returnRequest.safeParse(req.body)
  if (!parsed.success) return void res.status(400).json({ ok: false, error: 'INVALID_RETURN' })
  const error = receiveReturn(Number(req.params.id), req.user!.id, parsed.data, req.get('If-Match'))
  if (error) return void res.status(error === 'STALE_ORDER' ? 412 : 409).json({ ok: false, error })
  res.json({ ok: true, data: null })
})

router.post('/orders/:id/refunds', requirePermission('record_payments_and_refunds'), (req, res) => {
  const parsed = refundRequest.safeParse(req.body)
  if (!parsed.success) return void res.status(400).json({ ok: false, error: 'Invalid refund' })
  const error = recordRefund(Number(req.params.id), req.user!.id, parsed.data, req.get('If-Match'))
  if (error) return void res.status(error === 'STALE_ORDER' ? 412 : 409).json({ ok: false, error })
  res.json({ ok: true, data: null })
})

const changeStatus = requirePermission(req => req.body?.status === 'cancelled' ? 'cancel_orders' : 'pack_and_book_courier')
router.patch('/orders/:id/status', changeStatus, async (req, res) => {
  const db = getDb()
  const { status } = req.body
  if (!isFulfilment(status)) {
    res.status(400).json({ ok: false, error: 'Invalid fulfilment status' })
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
  if (existing.delivery_id === 'reserving' || existing.delivery_status === 'retrying') {
    res.status(409).json({ ok: false, error: 'Resolve the courier booking before changing this order' })
    return
  }
  const manualProgress = !existing.delivery_id && (status === 'dispatched' || status === 'delivered')
  if ((!manualProgress && status !== 'confirmed' && status !== 'cancelled') || !isValidTransition(String(existing.status), status)) {
    res.status(400).json({ ok: false, error: `Cannot transition from '${existing.status}' to '${status}'` })
    return
  }
  if (status === 'cancelled') {
    const failure = await cancelOrder(existing, req.user!.id)
    if (failure) return void res.status(failure.status).json({ ok: false, error: failure.error })
  } else {
    changeOrder(Number(req.params.id), { status }, { staffId: req.user!.id })
  }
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
  const { user_id, items, notes } = req.body

  if (!user_id || !items || !Array.isArray(items) || items.length === 0) {
    res.status(400).json({ ok: false, error: 'user_id and items array required' })
    return
  }
  if (!Number.isSafeInteger(user_id) || !db.prepare("SELECT 1 FROM users WHERE id = ? AND role = 'customer'").get(user_id)) {
    res.status(400).json({ ok: false, error: 'Customer required' })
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
    const addressId = db.prepare('SELECT id FROM addresses WHERE user_id=? AND is_default=1 LIMIT 1').pluck().get(user_id) as number | undefined
    const { orderId } = createOrder({
      userId: user_id,
      addressId,
      items: validated.items,
      notes,
      wholesale: true,
      staffId: req.user!.id,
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
  if (order.payment_status !== 'pending' || order.upi_status || order.status === 'cancelled' || order.payment_method === 'cash_on_delivery') {
    res.status(409).json({ ok: false, error: 'Cannot record payment for this order' })
    return
  }
  changeOrder(orderId, { payment_status: 'paid' }, { staffId: req.user!.id })
  res.json({ ok: true, data: null })
})

export default router
