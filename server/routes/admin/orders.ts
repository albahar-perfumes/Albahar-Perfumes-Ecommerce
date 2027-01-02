import { Router, type RequestHandler } from 'express'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { requirePermission } from '../../middleware/auth.js'
import { getDb } from '../../db/index.js'
import { manualPrices, UnavailableLine } from '../../lib/pricing.js'
import { sendInvoice } from '../../lib/invoice.js'
import { staffInvoiceLink } from '../../lib/invoiceLinks.js'
import { sendInvoiceEmail } from '../../lib/email.js'
import { parseOrderShipping, createOrder, orderGuestName, validateOrderItems } from '../../lib/createOrder.js'
import { logAdminAction } from '../../lib/audit.js'
import { cancelOrder } from '../../lib/cancelOrder.js'
import { changeOrder, correctCashPayment, historyFor, isFulfilment, isValidTransition, matchesCourierRevision, OWED_SQL, receiveSettlements, record } from '../../lib/orderState.js'
import { enrichOrdersWithItems, orderItemsFor } from '../../lib/orders.js'
import { blockedPhones, deliveryPhone, orderPhone, phoneDigits, updateRefusals, validPhone } from '../../lib/refusals.js'
import { receiveReturn, returnRequest } from '../../lib/returns.js'
import { commercialInvoice } from '../../lib/commercialInvoice.js'
import { isCancelling, type ExportRecord } from '../../lib/destinations.js'
import { bookShipment, linkShipment, notifyShipped, refreshShipment, settleCancellation } from '../../lib/shipments.js'
import { recordRefund, refundableBalance, refundRequest } from '../../lib/refunds.js'

const router = Router()
// The next job staff have for an order, in the order the work queue shows them. Finished orders have none.
const queues = 'pack failed refund courier settlement placed'
// Staff can refund less than the balance, so one refund after the last return or cancellation is enough.
const queue = `CASE WHEN o.upi_status='refund_pending' OR ((${refundableBalance})>0
    AND NOT EXISTS (SELECT 1 FROM refund_audit WHERE order_id=o.id AND state<>'rejected' AND history_id>coalesce((SELECT max(id)
      FROM order_history WHERE order_id=o.id AND new_value IN ('partial_return','returned','cancelled')),0))) THEN 'refund'
  WHEN o.status='confirmed' THEN 'pack' WHEN o.status='delivery_failed' THEN 'failed'
  WHEN o.status IN ('packed','dispatched') THEN 'courier' WHEN o.status='placed' THEN 'placed'
  WHEN o.status='delivered' AND o.settlement_status='pending' AND o.payment_status='pending' THEN 'placed'
  WHEN ${OWED_SQL} THEN 'settlement' END AS queue`
const partnerName = '(SELECT p.name FROM redemptions r JOIN partners p ON p.id=r.partner_id WHERE r.order_id=o.id) AS partner_name'
// Cleanup records this only after the last inquiry. The entry remains after payment or cancellation.
const paymentReview = `o.status='placed' AND o.payment_method='online' AND o.payment_status='pending'
  AND o.id IN (SELECT order_id FROM webhook_errors WHERE message LIKE 'Payment still unconfirmed.%') AS payment_review_required`
const nameAr = `coalesce(${orderGuestName}, u.name_ar)`
const nameEn = `coalesce(${orderGuestName}, u.name_en)`
const customerNames = `${nameAr} AS user_name_ar, ${nameEn} AS user_name_en`

function adminOrders(orders: Array<Record<string, unknown> & { id: number }>) {
  const history = historyFor(orders.map(o => o.id))
  const blocked = blockedPhones(orders.map(o => deliveryPhone(o.user_phone)))
  return enrichOrdersWithItems(orders, getDb()).map(({ export_data, delivery_event, ...o }) => {
    const phone = deliveryPhone(o.user_phone)
    const duties = export_data ? (JSON.parse(String(export_data)) as ExportRecord).duties : null
    return parseOrderShipping({ ...o, duties, delivery_event: delivery_event ? JSON.parse(String(delivery_event)) : null,
      history: history.get(Number(o.id)) ?? [], cash_blocked: blocked.has(phone), payment_review_required: !!o.payment_review_required,
      contact_phone: validPhone(phone) ? phone : null })
  })
}

router.get('/order-source-report', requirePermission('view_orders'), (req, res) => {
  const range = z.object({ from: z.iso.date(), to: z.iso.date() }).refine(d => d.from <= d.to).safeParse(req.query)
  if (!range.success) return void res.status(400).json({ ok: false, error: 'INVALID_DATES' })
  // Kuwait midnight is 21:00 UTC on the preceding day. Include the entire last day.
  const rows = getDb().prepare(`SELECT utm_source, utm_campaign, count(*) AS orders FROM orders
    WHERE status <> 'cancelled' AND created_at >= datetime(?, '-3 hours') AND created_at < datetime(?, '+21 hours')
    GROUP BY utm_source, utm_campaign ORDER BY orders DESC, utm_source, utm_campaign`).all(range.data.from, range.data.to)
  res.json({ ok: true, data: rows })
})

router.get('/orders', requirePermission('view_orders'), (req, res) => {
  const db = getDb()
  // Access logs keep the address, so a name, email or phone number arrives in a header.
  // A tab opened before this change still sends it in the address.
  let q = typeof req.query.q === 'string' ? req.query.q.trim() : ''
  try {
    q = decodeURIComponent(req.get('x-order-search') ?? '').trim() || q
  } catch {
    return void res.status(400).json({ ok: false, error: 'Invalid search' })
  }

  const active = req.query.view === 'queue'
  let sql = `SELECT o.id${active ? `, ${queue}` : ''} FROM orders o JOIN users u ON u.id = o.user_id WHERE 1=1`
  const params: unknown[] = []
  for (const field of ['status', 'payment_method', 'payment_status', 'settlement_status']) {
    const value = req.query[field]
    if (typeof value !== 'string' || !value || value === 'all') continue
    sql += ` AND o.${field} = ?`
    params.push(value)
  }
  // Invoices print the order number as ALB-12. Other numbers next to letters, such as in an email address, are not an order or phone number.
  const number = q.replace(/^ALB-(?=\p{Nd}+$)/iu, '')
  const typed = /\p{L}|@/u.test(number) ? '' : phoneDigits(number)
  // Only a number longer than a Kuwaiti one can start with the international prefix. A shorter one is part of a number.
  const digits = typed.length > 8 ? typed.replace(/^00/, '') : typed
  if (q) {
    // Match the phone number staff see on the order, however the customer typed it.
    db.function('delivery_phone', { deterministic: true }, deliveryPhone)
    sql += ` AND (${nameAr} LIKE ? ESCAPE '!' OR ${nameEn} LIKE ? ESCAPE '!' OR u.email LIKE ? ESCAPE '!'`
    params.push(...Array<string>(3).fill(`%${q.replace(/[!%_]/g, '!$&')}%`))
    if (digits) {
      sql += ' OR CAST(o.id AS TEXT) LIKE ?'
      params.push(`%${digits}%`)
    }
    if (digits.length > 2) {
      sql += ` OR delivery_phone(${orderPhone}) LIKE ?`
      params.push(`%${digits}%`)
    }
    sql += ')'
  }
  if (req.query.destination === 'international') sql += " AND o.country<>'KW'"
  if (req.query.destination === 'kuwait') sql += " AND o.country='KW'"
  if (req.query.view === 'settlement') sql += ` AND ${OWED_SQL}`
  // Find every match once, then read only this page in full.
  const newest = 'o.created_at DESC, o.id DESC'
  let ids: number[], counts: Record<string, number> | undefined, settlements: unknown
  if (active) {
    const waiting = db.prepare(`${sql} AND queue IS NOT NULL ORDER BY instr('${queues}', queue), ${newest}`).all(...params) as { id: number; queue: string }[]
    ids = waiting.map(o => o.id)
    counts = {}
    for (const o of waiting) counts[o.queue] = (counts[o.queue] ?? 0) + 1
    // One transfer can also cover orders that wait in the refund group.
    settlements = db.prepare(`SELECT COUNT(*) FROM orders o WHERE ${OWED_SQL}`).pluck().get()
  } else {
    // A full order number comes before other matches. Without a number, that sort only costs time.
    if (digits) params.push(Number(digits))
    ids = db.prepare(`${sql} ORDER BY ${digits ? 'o.id = ? DESC, ' : ''}${newest}`).pluck().all(...params) as number[]
  }
  const page = Math.max(1, parseInt(req.query.page as string) || 1)
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 50))
  const skip = (page - 1) * limit
  const orders = db.prepare(`SELECT o.*, ${customerNames}, u.email as user_email,
    ${orderPhone} AS user_phone, ${refundableBalance} AS refundable_fils, ${partnerName}, ${queue}, ${paymentReview}
    FROM json_each(?) page JOIN orders o ON o.id = page.value JOIN users u ON u.id = o.user_id ORDER BY page.key`)
    .all(JSON.stringify(ids.slice(skip, skip + limit))) as Array<Record<string, unknown> & { id: number }>
  const data = adminOrders(orders)
  res.json({ ok: true, data, total: ids.length, page, limit, queues: counts, settlements })
})

router.get('/orders/:id/invoice', requirePermission('view_orders'), (req, res) => sendInvoice(res, Number(req.params.id)))

function invoiceAction(action: 'link' | 'email' | 'whatsapp'): RequestHandler {
  return async (req, res) => {
    const id = Number(req.params.id)
    const link = staffInvoiceLink(id)
    if (!link) return void res.status(404).json({ ok: false, error: 'Order not found' })
    res.set('Cache-Control', 'private, no-store')
    const { url, phone, subject, email } = link
    if (action === 'link') return void res.json({ ok: true, data: { url } })
    if (action === 'whatsapp') {
      if (!/^[1-9]\d{7,14}$/.test(phone)) return void res.status(422).json({ ok: false, error: 'Invalid phone' })
    } else {
      if (!email || !z.email().safeParse(email).success) return void res.status(422).json({ ok: false, error: 'Invalid email' })
      if (!await sendInvoiceEmail(email, link)) {
        return void res.status(502).json({ ok: false, error: 'Could not confirm invoice email' })
      }
    }
    record(id, 'invoice', null, action, { staffId: req.user!.id })
    res.json({ ok: true, data: action === 'whatsapp' ? { url, phone, subject } : null })
  }
}

router.post('/orders/:id/invoice-link', requirePermission('view_orders'), invoiceAction('link'))
router.post('/orders/:id/invoice-email', requirePermission('view_orders'), invoiceAction('email'))
router.post('/orders/:id/invoice-whatsapp', requirePermission('view_orders'), invoiceAction('whatsapp'))

router.get('/orders/:id', requirePermission('view_orders'), (req, res) => {
  const db = getDb()
  const order = db.prepare(`SELECT o.*, ${customerNames}, u.email as user_email,
    ${orderPhone} AS user_phone, ${refundableBalance} AS refundable_fils, u.role as user_role, ${partnerName}, ${queue}, ${paymentReview}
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
  const result = receiveSettlements(parsed.data.order_ids, parsed.data.received_on, req.user!.id, req.get('If-Match'))
  if (result === 'STALE_ORDER') return void res.status(412).json({ ok: false, error: result })
  if (!result) {
    return void res.status(409).json({ ok: false, error: 'Check the order dates and pending settlements' })
  }
  res.json({ ok: true, data: null })
})

router.post('/orders/:id/refusal', requirePermission('pack_and_book_courier'), (req, res) => {
  const result = updateRefusals(Number(req.params.id), req.user!.id, 'refuse', req.get('If-Match'))
  if (result === 'STALE_ORDER') return void res.status(412).json({ ok: false, error: result })
  if (!result) return void res.status(409).json({ ok: false, error: 'Cannot record this refusal' })
  res.json({ ok: true, data: null })
})

router.post('/orders/:id/clear-cash-block', requirePermission('record_payments_and_refunds'), (req, res) => {
  const result = updateRefusals(Number(req.params.id), req.user!.id, 'clear', req.get('If-Match'), req.body?.phone)
  if (result === 'STALE_ORDER') return void res.status(412).json({ ok: false, error: result })
  if (!result) return void res.status(409).json({ ok: false, error: 'No cash block for this number' })
  res.json({ ok: true, data: null })
})

router.post('/orders/:id/returns', requirePermission('record_payments_and_refunds'), (req, res) => {
  const parsed = returnRequest.safeParse(req.body)
  if (!parsed.success) return void res.status(400).json({ ok: false, error: 'INVALID_RETURN' })
  const result = receiveReturn(Number(req.params.id), req.user!.id, parsed.data, req.get('If-Match'))
  if (typeof result === 'string') return void res.status(result === 'STALE_ORDER' ? 412 : 409).json({ ok: false, error: result })
  res.json({ ok: true, data: result })
})

router.post('/orders/:id/refunds', requirePermission('record_payments_and_refunds'), (req, res) => {
  const parsed = refundRequest.safeParse(req.body)
  if (!parsed.success) return void res.status(400).json({ ok: false, error: 'Invalid refund' })
  const error = recordRefund(Number(req.params.id), req.user!.id, parsed.data, req.get('If-Match'))
  if (error) return void res.status(error === 'STALE_ORDER' ? 412 : 409).json({ ok: false, error })
  res.json({ ok: true, data: null })
})

const cashCorrection = z.object({ payment_status: z.enum(['pending', 'paid']), note: z.string().trim().min(1).max(500) }).strict()
router.post('/orders/:id/cash-payment', requirePermission('record_payments_and_refunds'), (req, res) => {
  const parsed = cashCorrection.safeParse(req.body)
  if (!parsed.success) return void res.status(400).json({ ok: false, error: 'Invalid correction' })
  const { payment_status, note } = parsed.data
  const error = correctCashPayment(Number(req.params.id), payment_status, req.user!.id, note, req.get('If-Match'))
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
  // A colleague can book a courier while staff decide whether to cancel. Never cancel a booking they did not see.
  const revision = req.get('If-Match')
  if (revision !== undefined && !matchesCourierRevision(existing, revision)) {
    res.status(412).json({ ok: false, error: 'STALE_ORDER' })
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
  // Pack N Move does not document its tracking events, so staff can record a step that the shop did not recognize.
  const booked = existing.country !== 'KW' && !!existing.delivery_id && !isCancelling(existing.delivery_status)
  const manualProgress = (booked && existing.status === 'dispatched' && status === 'delivery_failed') || ((booked || !existing.delivery_id) && (status === 'dispatched' || status === 'delivered'))
  if ((!manualProgress && status !== 'confirmed' && status !== 'cancelled') || !isValidTransition(String(existing.status), status)) {
    res.status(400).json({ ok: false, error: `Cannot transition from '${existing.status}' to '${status}'` })
    return
  }
  if (status === 'cancelled') {
    const failure = await cancelOrder(existing, req.user!.id)
    if (failure) {
      const { status, error, ...data } = failure
      return void res.status(status).json({ ok: false, error, data })
    }
  } else {
    db.transaction(() => {
      changeOrder(Number(req.params.id), { status }, { staffId: req.user!.id })
      // A failed parcel must not block the next booking.
      if (status === 'delivery_failed') db.prepare("UPDATE orders SET delivery_status='failed' WHERE id=?").run(existing.id)
    })()
    if (booked && status === 'dispatched') notifyShipped(Number(existing.id))
  }
  const { export_data: _exportData, ...order } = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(req.params.id)) as Record<string, unknown>
  res.json({ ok: true, data: parseOrderShipping(order) })
})

const ship = requirePermission('pack_and_book_courier')
router.post('/orders/:id/shipment', ship, async (req, res) => {
  const id = Number(req.params.id)
  const order = getDb().prepare('SELECT * FROM orders WHERE id=?').get(id) as Record<string, unknown> | undefined
  if (!order) return void res.status(404).json({ ok: false, error: 'Order not found' })
  const revision = req.get('If-Match')
  if (revision !== undefined && !matchesCourierRevision(order, revision)) return void res.status(412).json({ ok: false, error: 'STALE_ORDER' })
  const shipment = await bookShipment(id, req.user!.id)
  if (shipment === 'busy') return void res.status(409).json({ ok: false, error: 'SHIPMENT_BUSY' })
  if (shipment === 'unknown') return void res.status(409).json({ ok: false, error: 'SHIPMENT_UNKNOWN' })
  if ('error' in shipment) return void res.status(502).json({ ok: false, error: shipment.error, data: { reason: shipment.reason } })
  res.json({ ok: true, data: shipment })
})

router.post('/orders/:id/shipment/link', ship, async (req, res) => {
  const parsed = z.object({ number: z.string().trim(), reference: z.string() }).strict().safeParse(req.body)
  if (!parsed.success) return void res.status(400).json({ ok: false, error: 'Shipment number and booking reference required' })
  if (!await linkShipment(Number(req.params.id), parsed.data.reference, parsed.data.number, req.user!.id)) {
    return void res.status(409).json({ ok: false, error: 'Pack N Move did not confirm this number' })
  }
  res.json({ ok: true, data: null })
})

router.post('/orders/:id/shipment/refresh', ship, async (req, res) => {
  const result = await refreshShipment(Number(req.params.id))
  if (result === false) return void res.status(409).json({ ok: false, error: 'No active shipment' })
  if (result === null) return void res.status(502).json({ ok: false, error: 'Pack N Move did not answer' })
  res.json({ ok: true, data: result })
})

const decision = z.object({ number: z.string(), request: z.number().int(), approved: z.boolean(), note: z.string().trim().min(1).max(500) }).strict()
router.post('/orders/:id/shipment/cancellation', ship, (req, res) => {
  const parsed = decision.safeParse(req.body)
  if (!parsed.success) return void res.status(400).json({ ok: false, error: 'Invalid decision' })
  const { number, request, approved, note } = parsed.data
  if (!settleCancellation(Number(req.params.id), number, request, approved, note, req.user!.id)) {
    return void res.status(409).json({ ok: false, error: 'STALE_ORDER' })
  }
  res.json({ ok: true, data: null })
})

const customs = z.object({ status: z.enum(['waiting', 'held', 'cleared']), reference: z.string() }).strict()
router.post('/orders/:id/customs', ship, (req, res) => {
  const parsed = customs.safeParse(req.body)
  if (!parsed.success) return void res.status(400).json({ ok: false, error: 'Invalid customs status' })
  const saved = getDb().prepare("UPDATE orders SET customs_status=? WHERE id=? AND country<>'KW' AND status IN ('packed','dispatched') AND booking_reference=?")
    .run(parsed.data.status, Number(req.params.id), parsed.data.reference)
  if (!saved.changes) return void res.status(409).json({ ok: false, error: 'No active shipment' })
  logAdminAction(req.user!.id, 'set_customs_status', 'order', Number(req.params.id), parsed.data)
  res.json({ ok: true, data: null })
})

router.get('/orders/:id/commercial-invoice', requirePermission('view_orders'), (req, res) => commercialInvoice(res, Number(req.params.id)))

const createManualOrders = requirePermission('create_manual_orders')
router.get('/orders/draft/options', createManualOrders, (_req, res) => {
  const db = getDb()
  const users = db.prepare(`SELECT id, name_en, name_ar, email, is_wholesale FROM users
    WHERE role = 'customer' ORDER BY id DESC`).all()
  const products = db.prepare(`SELECT p.id,p.name_en,p.name_ar,p.sku,p.volume,q.price,q.list_price,q.wholesale_price,q.wholesale_list_price FROM products p LEFT JOIN
    (SELECT product_id,${manualPrices} FROM prices WHERE variant_id IS NULL) q ON q.product_id=p.id ORDER BY p.id DESC`).all()
  const variants = db.prepare(`SELECT v.id,v.product_id,v.name_ar,v.name_en,q.price,q.list_price,q.wholesale_price,q.wholesale_list_price FROM product_variants v JOIN
    (SELECT variant_id,${manualPrices} FROM prices) q ON q.variant_id=v.id ORDER BY v.price,v.id`).all()
  res.json({ ok: true, data: { users, products, variants } })
})

router.get('/orders/draft/addresses/:userId', createManualOrders, (req, res) => {
  const addresses = getDb().prepare(`SELECT a.id, a.label, a.street, a.city, a.area, a.block, a.building, a.floor, a.apartment, a.is_default
    FROM addresses a JOIN users u ON u.id=a.user_id WHERE a.country='KW' AND u.id=? AND u.role='customer'
    ORDER BY a.is_default DESC, a.id DESC`).all(Number(req.params.userId))
  res.set('Cache-Control', 'private, no-store')
  res.json({ ok: true, data: addresses })
})

router.post('/orders/draft', createManualOrders, (req, res) => {
  const db = getDb()
  const { user_id, items, notes, price_type = 'retail', payment_method = 'online', address_id } = req.body
  if (price_type !== 'retail' && price_type !== 'wholesale') return void res.status(400).json({ ok: false, error: 'Invalid price type' })
  if (payment_method !== 'online' && payment_method !== 'cash_on_delivery') return void res.status(400).json({ ok: false, error: 'Invalid payment method' })
  if (address_id !== undefined && !Number.isSafeInteger(address_id)) return void res.status(400).json({ ok: false, error: 'Invalid delivery address' })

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

  // The form reuses the attempt ID after a lost response. Check for a saved order before creating another.
  const attempt = z.uuid().optional().safeParse(req.body.attempt)
  if (!attempt.success) return void res.status(400).json({ ok: false, error: 'Invalid attempt' })
  const submit = db.transaction(() => {
    // Read the destination under the same lock as createOrder. Customers can edit it in place.
    const address = db.prepare<unknown[], { id: number } & Record<string, unknown>>(`SELECT id, street, city, area, block, building, floor, apartment, latitude, longitude
      FROM addresses WHERE user_id=? AND country='KW' AND ${address_id === undefined ? 'is_default=1' : 'id=?'} LIMIT 1`)
      .get(...(address_id === undefined ? [user_id] : [user_id, address_id]))
    const requestKey = createHash('sha256').update(JSON.stringify([
      req.user!.id, user_id, price_type, payment_method, address, notes, req.body.expected_subtotal, req.body.expected_prices,
      validated.items.map(item => [item.product_id, item.variant_id, item.quantity]),
    ])).digest('hex')
    const prior = attempt.data && db.prepare(`SELECT a.order_id, a.request_key, o.status FROM manual_order_attempts a
      JOIN orders o ON o.id = a.order_id WHERE a.attempt = ?`).get(attempt.data) as
      { order_id: number; request_key: string; status: string } | undefined
    if (prior) {
      const same = prior.request_key === requestKey && prior.status !== 'cancelled'
      return { orderId: prior.order_id, prior: same ? 'same' : 'different' } as const
    }
    if (!address) throw new Error('INVALID_ADDRESS')
    const shown = req.body.expected_address as Record<string, unknown> | undefined
    const fields = ['id', 'street', 'city', 'area', 'block', 'building', 'floor', 'apartment']
    if (shown !== undefined && fields.some(field => address[field] !== shown?.[field])) throw new Error('INVALID_ADDRESS')
    const customer = db.prepare<[number], { phone: string | null; is_wholesale: number }>(
      "SELECT phone, is_wholesale FROM users WHERE id=? AND role='customer'").get(user_id)
    if (!customer) throw new Error('Customer required')
    // A prior submission may itself have changed this setting. Only check it for new orders.
    if (req.body.expected_is_wholesale !== undefined && req.body.expected_is_wholesale !== !!customer.is_wholesale) {
      throw new Error('WHOLESALE_CHANGED')
    }
    const phone = deliveryPhone(customer.phone)
    if (!validPhone(phone)) throw new Error(payment_method === 'cash_on_delivery' ? 'CASH_PHONE' : 'INVALID_PHONE')
    const { orderId } = createOrder({
      userId: user_id,
      addressId: address.id,
      items: validated.items,
      notes,
      wholesale: price_type === 'wholesale',
      expectedSubtotal: req.body.expected_subtotal,
      expectedPrices: req.body.expected_prices,
      staffId: req.user!.id,
      rememberPriceType: req.user!.permissions.includes('edit_wholesale_prices'),
      checkout: { method: payment_method, phone },
    })
    if (attempt.data) db.prepare('INSERT INTO manual_order_attempts (attempt, request_key, order_id) VALUES (?, ?, ?)').run(attempt.data, requestKey, orderId)
    return { orderId, prior: null }
  })

  try {
    const { orderId, prior } = submit.immediate()
    if (prior === 'different') return void res.status(409).json({ ok: false, error: 'ORDER_ALREADY_CREATED', data: { id: orderId } })
    const order = db.prepare(`
      SELECT o.*, u.name_ar as user_name_ar, u.name_en as user_name_en, u.email as user_email, u.phone as user_phone
      FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?
    `).get(orderId)
    const orderItems = orderItemsFor(db, [orderId])
    res.status(prior ? 200 : 201).json({ ok: true, data: parseOrderShipping({ ...(order as object), items: orderItems, already_created: !!prior } as Record<string, unknown>) })
  } catch (e) {
    if (e instanceof UnavailableLine) return void res.status(400).json({ ok: false, error: 'CHECKOUT_SIZE_CHANGED' })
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
