import { Router } from 'express'
import { getDb } from '../db/index.js'
import { requireAuth } from '../middleware/auth.js'
import { sendInvoice } from '../lib/invoice.js'
import { confirmationLink, validInvoiceLink } from '../lib/invoiceLinks.js'
import { createOrder, parseOrderShipping, validateOrderItems } from '../lib/createOrder.js'
import { restoreStock } from '../lib/inventory.js'
import { changeOrder, isFulfilment } from '../lib/orderState.js'
import { validateOrderSig } from './payments/core.js'
import { enrichOrdersWithItems, orderItemsFor } from '../lib/orders.js'
import type { Duties } from '../lib/destinations.js'

const router = Router()
// A booking can have a URL before pickup. A new attempt must earn its own dispatch.
const customerTrackingUrl = `CASE WHEN o.delivery_tracking_url LIKE 'https://%' AND (
  o.status IN ('dispatched','delivered','returned') OR
  (o.status IN ('delivery_failed','cancelled') AND (SELECT new_value FROM order_history
    WHERE order_id=o.id AND field='fulfilment' AND new_value IN ('confirmed','packed','dispatched')
    ORDER BY id DESC LIMIT 1)='dispatched')) THEN o.delivery_tracking_url END AS delivery_tracking_url`
const customerFields = `o.id, o.user_id, o.status, o.payment_status, o.payment_method, o.total, o.discount, o.coupon_id,
  o.shipping_fee, o.address_id, o.shipping_address, o.notes, o.created_at, o.delivery_status, o.country,
  json_extract(o.export_data, '$.duties') AS duties, ${customerTrackingUrl}`

router.get('/', requireAuth, (req, res) => {
  const db = getDb()
  const page = Math.max(1, parseInt(req.query.page as string) || 1)
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit as string) || 20))
  // Keep the first order on page one at the top even when a newer order arrives.
  const through = req.query.through === undefined ? null : Number(req.query.through)
  if (through !== null && (!Number.isSafeInteger(through) || through < 1)) {
    return void res.status(400).json({ ok: false, error: 'Invalid order' })
  }
  const history = `FROM orders o WHERE o.user_id = @user AND (@through IS NULL OR
    (coalesce(o.created_at, ''), o.id) <= (SELECT coalesce(created_at, ''), id FROM orders WHERE id = @through AND user_id = @user))`
  const params = { user: req.user!.id, through }
  const orders = db.prepare(
    `SELECT ${customerFields} ${history} ORDER BY o.created_at DESC, o.id DESC LIMIT @limit OFFSET @offset`
  ).all({ ...params, limit, offset: (page - 1) * limit }) as Array<Record<string, unknown> & { id: number }>
  const countRow = db.prepare(`SELECT COUNT(*) as total ${history}`).get(params) as { total: number }

  res.json({ ok: true, data: enrichOrdersWithItems(orders, db).map((o) => parseOrderShipping(o as Record<string, unknown>)), total: countRow.total, page, limit })
})

router.get('/:id/invoice', requireAuth, (req, res) => sendInvoice(res, Number(req.params.id), req.user!.id))

router.get('/:id/invoice-link', (req, res) => {
  res.set('Cache-Control', 'private, no-store')
  const id = Number(req.params.id)
  const link = typeof req.query.sig === 'string' && validateOrderSig(id, req.query.sig) && confirmationLink(id, req.query.lang)
  if (!link) return void res.status(404).json({ ok: false, error: 'Contact the store for a new invoice link.' })
  res.json({ ok: true, data: link })
})

router.get('/:id/guest-invoice', (req, res) => {
  res.set('Cache-Control', 'private, no-store')
  const id = Number(req.params.id)
  if (!validInvoiceLink(id, req.query.token)) {
    return void res.status(404).type('text').send(req.query.lang === 'ar'
      ? 'هذا الرابط غير صالح أو انتهت صلاحيته. تواصل مع المتجر للحصول على رابط جديد.'
      : 'This invoice link is invalid or expired. Contact the store for a new link.')
  }
  sendInvoice(res, id)
})

router.get('/:id/tracking', (req, res) => {
  res.set('Cache-Control', 'private, no-store')
  const id = Number(req.params.id)
  const db = getDb()
  const guest = !req.user && typeof req.query.sig === 'string' && validateOrderSig(id, req.query.sig)
  const order = Number.isSafeInteger(id) && id > 0 && db.prepare(`SELECT o.id, o.status, o.country, json_extract(o.export_data, '$.duties') AS duties,
    json_extract(o.export_data, '$.estimate') AS estimate, ${customerTrackingUrl}
    FROM orders o WHERE o.id=? AND (o.user_id=? OR ?=1)`).get(id, req.user?.id ?? null, Number(guest)) as
    { id: number; status: string; country: string; duties: Duties | null; estimate: string | null; delivery_tracking_url: string | null } | undefined
  if (!order) return void res.status(404).json({ ok: false, error: 'Order not found' })

  const events = db.prepare(`SELECT new_value AS status, created_at AS time, old_value IS NULL AS initial
    FROM order_history WHERE order_id=? AND field='fulfilment' AND note IS NOT 'migration' ORDER BY id`)
    .all(id) as { status: string; time: string; initial: number }[]
  const steps = []
  for (const { status, time, initial } of events) {
    if (!isFulfilment(status)) continue
    // Cash and manual orders are placed and confirmed in the same transaction.
    if (initial && status === 'confirmed') steps.push({ status: 'placed', time })
    steps.push({ status, time })
  }
  res.json({ ok: true, data: { ...order, estimate: order.estimate && JSON.parse(order.estimate), steps } })
})

router.get('/:id', requireAuth, (req, res) => {
  const db = getDb()
  const order = db.prepare(`SELECT ${customerFields} FROM orders o WHERE id = ? AND user_id = ?`).get(Number(req.params.id), req.user!.id) as Record<string, unknown> | undefined
  if (!order) {
    res.status(404).json({ ok: false, error: 'Order not found' })
    return
  }
  const items = orderItemsFor(db, [Number(req.params.id)])
  res.json({ ok: true, data: parseOrderShipping({ ...order, items } as Record<string, unknown>) })
})

router.post('/', requireAuth, (req, res) => {
  const { items, coupon_code, notes, address_id } = req.body

  const validated = validateOrderItems(items)
  if ('error' in validated) {
    res.status(400).json({ ok: false, error: validated.error })
    return
  }

  if (address_id != null && typeof address_id !== 'number') {
    res.status(400).json({ ok: false, error: 'Invalid address_id' })
    return
  }

  let orderId: number
  try {
    orderId = createOrder({
      userId: req.user!.id,
      items: validated.items,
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
    SELECT ${customerFields}, u.name_ar as user_name_ar, u.name_en as user_name_en, u.email as user_email
    FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?
  `).get(orderId) as Record<string, unknown>

  res.status(201).json({ ok: true, data: parseOrderShipping({ ...order, items: orderItemsFor(db, [orderId]) }) })
})

router.patch('/:id/cancel', requireAuth, (req, res) => {
  const db = getDb()
  const order = db.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user!.id) as Record<string, unknown> | undefined
  if (!order) {
    res.status(404).json({ ok: false, error: 'Order not found' })
    return
  }
  if (order.status !== 'placed') {
    res.status(400).json({ ok: false, error: 'Only placed orders can be cancelled' })
    return
  }
  const txn = db.transaction(() => {
    const updated = db.prepare(`UPDATE orders SET
      upi_status = CASE WHEN upi_status IN ('pending', 'verifying') THEN 'cancelled' ELSE upi_status END
      WHERE id = ? AND status = 'placed'`).run(order.id)
    if (updated.changes === 0) return
    changeOrder(Number(order.id), { status: 'cancelled' }, 'customer')
    restoreStock(order.id as number)
  })
  txn()
  res.json({ ok: true, data: null })
})

export default router
