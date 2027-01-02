import { Router } from 'express'
import { createHmac, randomUUID } from 'node:crypto'
import { getDb } from '../../db/index.js'
import { createOrder, validateOrderItems } from '../../lib/createOrder.js'
import { UnavailableLine } from '../../lib/pricing.js'
import { orderItemsFor } from '../../lib/orders.js'
import { UPAY_API_KEY, SERVER_URL, signOrderId, upayCharge } from './core.js'
import { restoreStock } from '../../lib/inventory.js'
import { changeOrder } from '../../lib/orderState.js'
import { estimateFee } from '../../lib/armada.js'
import { getSettings } from '../../lib/settings.js'
import { deliveryPhone, validPhone } from '../../lib/refusals.js'
import { isKuwaitAddress, namesAnotherCountry } from '../../lib/kuwaitAddressData.js'
import { notifyConfirmedOrder } from '../../lib/paymentOrchestrator.js'
import { foreignAddress, internationalPhone } from '../../lib/international.js'

const router = Router()
const addressFields = ['recipient', 'street', 'city', 'region', 'postal_code', 'area', 'block', 'building', 'floor', 'apartment', 'latitude', 'longitude']
const attemptId = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i
// Keep the unique attempt after the recovery window, so a stale replay cannot buy again.
const expired = "unixepoch(o.created_at) <= unixepoch('now', '-1 day')"

// Check a lost response without reserving more stock or quoting today's price.
// The attempt ID alone never authorizes a guest invoice or order signature.
router.post('/checkout/cash-attempt', (req, res) => {
  res.set('Cache-Control', 'private, no-store')
  const { cash_attempt, guest_email, phone } = req.body ?? {}
  if (typeof cash_attempt !== 'string' || !attemptId.test(cash_attempt)) {
    return void res.status(400).json({ ok: false, error: 'Invalid cash attempt' })
  }
  // Claim the same unique ID as the order transaction. A null order_id retires
  // an interrupted attempt before a late delivery quote can commit its order.
  const db = getDb()
  db.prepare('INSERT INTO direct_cash_attempts (attempt) VALUES (?) ON CONFLICT(attempt) DO NOTHING').run(cash_attempt)
  const order = db.prepare(`SELECT o.id, o.user_id, o.guest_locale, u.email, json_extract(o.shipping_address, '$.phone') AS phone, ${expired} AS expired
    FROM direct_cash_attempts a JOIN orders o ON o.id=a.order_id JOIN users u ON u.id=o.user_id WHERE a.attempt=?`)
    .get(cash_attempt) as { id: number; user_id: number; guest_locale: string | null; email: string; phone: string; expired: number } | undefined
  if (!order) return void res.json({ ok: true, data: null })
  if (order.expired) return void res.status(410).json({ ok: false, error: 'CASH_ATTEMPT_EXPIRED' })
  const matches = req.user ? !order.guest_locale && req.user.id === order.user_id
    : order.guest_locale && order.email === guest_email && order.phone === deliveryPhone(phone)
  if (!matches) return void res.status(403).json({ ok: false, error: 'CASH_ATTEMPT_CONFLICT' })
  res.json({ ok: true, data: { order_id: order.id, payment_method: 'cash_on_delivery', sig: signOrderId(order.id) } })
})

function tag(value: unknown) {
  // Allow any tag that fits the store's 32 KiB request header limit without merging long names.
  return typeof value === 'string' && value.length <= 32768 ? value.trim() || null : null
}

router.post('/checkout', async (req, res) => {
  const { items, coupon_code, notes, address_id, guest_email, guest_name, expected_discount, expected_shipping_fee, expected_coupon_skipped } = req.body
  const isGuest = !req.user
  // A login that has ended must not order as a guest. The app treats 401 as the end of the session.
  if (req.loginEnded || (isGuest && req.headers.authorization?.startsWith('Bearer '))) return void res.status(401).json({ ok: false, error: 'Unauthorized' })
  const method = req.body.payment_method ?? 'online'
  if (method !== 'cash_on_delivery' && method !== 'online') {
    return void res.status(400).json({ ok: false, error: 'Invalid payment method' })
  }
  const cash = method === 'cash_on_delivery'

  const validated = validateOrderItems(items)
  if ('error' in validated) {
    res.status(400).json({ ok: false, error: validated.error })
    return
  }
  const sanitizedItems = validated.items
  if (req.body.buy_now !== undefined && (req.body.buy_now !== true || sanitizedItems.length !== 1)) {
    return void res.status(400).json({ ok: false, error: 'Buy Now requires one item' })
  }
  // Older cart clients omit the ID. Buy Now has always required one for cash.
  const attempt = cash ? req.body.cash_attempt : undefined
  if (cash && (req.body.buy_now || attempt !== undefined) && (typeof attempt !== 'string' || !attemptId.test(attempt))) {
    return void res.status(400).json({ ok: false, error: 'Invalid cash attempt' })
  }

  if (!cash && !UPAY_API_KEY) {
    res.status(500).json({ ok: false, error: 'Payment gateway not configured' })
    return
  }

  const address = req.body.address as { country?: string; street: string; city: string; area: string; block?: string; building?: string; label?: string; floor?: string; apartment?: string; latitude?: number; longitude?: number } | undefined

  if (address_id != null ? isGuest || !Number.isSafeInteger(address_id) || address_id < 1 : !address?.street) {
    res.status(400).json({ ok: false, error: 'Delivery address is required' })
    return
  }
  if (cash && !address_id && !isKuwaitAddress({ ...address, city: address?.city || 'Kuwait' })) {
    return void res.status(400).json({ ok: false, error: 'CASH_ADDRESS' })
  }

  const db = getDb()

  if (isGuest && !guest_email) {
    return void res.status(400).json({ ok: false, error: 'Email is required for guest checkout' })
  }
  // An address without a country is in Kuwait.
  const foreign = !address_id && address && namesAnotherCountry(address) ? foreignAddress.safeParse(address) : null
  if (foreign && !foreign.success) return void res.status(400).json({ ok: false, error: 'INVALID_ADDRESS' })
  if (!address_id && !foreign && !address?.area) {
    return void res.status(400).json({ ok: false, error: 'Street and area are required' })
  }
  const fullAddr = address_id
    ? db.prepare('SELECT * FROM addresses WHERE id=? AND user_id=?').get(address_id,req.user!.id) as typeof address
    : address && { ...address, city: address.city || 'Kuwait' }
  if (!fullAddr) {
    const error = req.body.expected_address?.id === address_id ? 'ADDRESS_CHANGED' : 'Invalid delivery address'
    return void res.status(400).json({ ok: false, error })
  }
  const abroad = namesAnotherCountry(fullAddr)
  // Never return a guest's signed confirmation for a different request, even
  // if a caller reuses the same attempt ID. Don't store a second copy of the address.
  const requestKey = attempt && createHmac('sha256', process.env.TOKEN_SECRET || '').update(JSON.stringify([
    req.user?.id, guest_email, guest_name, req.body.phone, address_id, fullAddr, sanitizedItems,
    req.body.expected_prices, req.body.expected_total, coupon_code, notes,
    // Keep the original key for retries from clients that sent only a total.
    ...(expected_discount === undefined && expected_shipping_fee === undefined ? [] : [expected_discount, expected_shipping_fee]),
    ...(expected_coupon_skipped === undefined ? [] : [expected_coupon_skipped]),
  ])).digest('hex')
  const actualDeliveryFee = abroad ? null : await estimateFee({ address: {
    area: fullAddr.area, block: fullAddr.block, street: fullAddr.street, building: fullAddr.building,
    latitude: fullAddr.latitude, longitude: fullAddr.longitude,
  } })

  // Do not leave a guest account or address behind when stock, prices or a code change.
  // The fee lookup stays outside the write transaction.
  const submit = db.transaction(() => {
    if (attempt) {
      const prior = db.prepare(`SELECT a.order_id, a.request_key, o.buy_now, ${expired} AS expired FROM direct_cash_attempts a
        LEFT JOIN orders o ON o.id=a.order_id WHERE a.attempt=?`).get(attempt) as
        { order_id: number | null; request_key: string | null; buy_now: number | null; expired: number } | undefined
      if (prior) {
        if (!prior.order_id || prior.expired || prior.request_key !== requestKey || !!prior.buy_now !== !!req.body.buy_now) {
          throw new Error('CASH_ATTEMPT_CONFLICT')
        }
        return { orderId: prior.order_id, replay: true } as const
      }
    }
    // The shopper can edit a saved address in another tab. Never send the parcel to one that this page did not show.
    const shown = req.body.expected_address as Record<string, unknown> | undefined
    if (address_id && shown) {
      const saved = db.prepare('SELECT * FROM addresses WHERE id=?').get(address_id) as Record<string, unknown> | undefined
      if (!saved || addressFields.some(field => (saved[field] ?? '') !== (shown[field] ?? ''))) throw new Error('ADDRESS_CHANGED')
    }
    if (isGuest) {
      db.prepare(`INSERT INTO users(email,name_en,name_ar,password_hash,role,locale)
        VALUES (?,?,?,'','customer','en') ON CONFLICT(email) DO NOTHING`)
        .run(guest_email, guest_name || 'Guest', guest_name || 'ضيف')
    }
    const user = db.prepare(`SELECT id, name_ar, name_en, email, phone, locale FROM users WHERE ${isGuest ? 'email' : 'id'}=?`)
      .get(isGuest ? guest_email : req.user!.id) as { id: number; name_ar: string; name_en: string; email: string; phone: string | null; locale: string }
    const phone: unknown = req.body.phone
    const customerPhone = abroad
      ? internationalPhone(phone || (isGuest ? null : user.phone))
      : deliveryPhone(phone === undefined && !isGuest ? user.phone : phone)
    if (customerPhone === null) throw new Error('INTERNATIONAL_PHONE')
    // Older online callers can omit the field. With a phone on file, an empty
    // order phone would let dispatch and discounts use that account's number.
    if ((cash || phone !== undefined || user.phone) && !validPhone(customerPhone)) {
      throw new Error(cash ? 'CASH_PHONE' : 'INVALID_PHONE')
    }
    let addressId = address_id
    if (!addressId && !foreign) {
      const coords = typeof fullAddr.latitude === 'number' && typeof fullAddr.longitude === 'number'
      addressId = Number(db.prepare(`INSERT INTO addresses (user_id,label,street,city,area,block,building,floor,apartment,latitude,longitude,is_default)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,0)`).run(user.id, fullAddr.label || null, fullAddr.street, fullAddr.city, fullAddr.area,
        fullAddr.block || null, fullAddr.building || null, fullAddr.floor || null, fullAddr.apartment || null,
        coords ? fullAddr.latitude : null, coords ? fullAddr.longitude : null).lastInsertRowid)
    }
    const guestName = typeof guest_name === 'string' ? guest_name.trim() : ''
    const locale: unknown = req.body.locale
    const language = locale === 'ar' || locale === 'en' ? locale : user.locale === 'ar' ? 'ar' : 'en'
    const { orderId } = createOrder({ userId: user.id, items: sanitizedItems, couponCode: coupon_code, notes, addressId, address: foreign?.data,
      guestName: isGuest ? guestName || 'Guest' : undefined,
      orderSource: { source: tag(req.body.utm_source), medium: tag(req.body.utm_medium), campaign: tag(req.body.utm_campaign) },
      guestLocale: isGuest ? language : undefined,
      expectedPrices: req.body.expected_prices, shippingFee: actualDeliveryFee ?? getSettings().deliveryFee,
      checkout: { expectedTotal: req.body.expected_total, expectedDiscount: expected_discount, expectedShippingFee: expected_shipping_fee,
        expectedCouponSkipped: expected_coupon_skipped,
        phone: customerPhone, method, expectedDuties: req.body.expected_duties,
        expectedEstimate: req.body.expected_estimate === undefined ? undefined : { locale: language, text: req.body.expected_estimate } } })
    // A payment can return in a different tab. Mark the order inside the same
    // transaction so a retry can recover the exact selection without a saved cart.
    if (req.body.buy_now) db.prepare('UPDATE orders SET buy_now=1 WHERE id=?').run(orderId)
    if (attempt) db.prepare('INSERT INTO direct_cash_attempts (attempt, request_key, order_id) VALUES (?, ?, ?)').run(attempt, requestKey, orderId)
    return { orderId, user, customerPhone, addressId, language, replay: false } as const
  })
  let result: ReturnType<typeof submit>
  try {
    result = submit.immediate()
  } catch (e) {
    if (e instanceof UnavailableLine) {
      return void res.status(400).json({ ok: false, error: 'CART_UNAVAILABLE', data: { line_index: e.index } })
    }
    const msg = e instanceof Error ? e.message : 'Order creation failed'
    return void res.status(msg === 'CASH_ATTEMPT_CONFLICT' ? 409 : 400).json({ ok: false, error: msg })
  }
  const { orderId } = result

  if (cash || result.replay) {
    if (!result.replay) notifyConfirmedOrder(orderId)
    return void res.json({ ok: true, data: { order_id: orderId, payment_method: method, sig: signOrderId(orderId) } })
  }

  const { user, customerPhone, language } = result
  const paymentReference = randomUUID().replaceAll('-', '')
  db.prepare("UPDATE orders SET upi_status = 'pending', upi_reference = ? WHERE id = ?").run(paymentReference, orderId)

  const order = db.prepare(`SELECT o.*, u.name_ar as user_name_ar, u.name_en as user_name_en, u.email as user_email
    FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?`).get(orderId) as Record<string, unknown>

  const orderItems = orderItemsFor<{
    product_name_en: string; product_name_ar: string; variant_name_en: string | null; variant_name_ar: string | null; quantity: number; unit_price: number
  }>(db, [orderId])

  const useAr = language === 'ar'
  // Gateway line items are self-describing: the variant size rides along with
  // the product name.
  const lineName = (i: typeof orderItems[number]) => {
    const name = useAr ? i.product_name_ar : i.product_name_en
    const variant = useAr ? i.variant_name_ar : i.variant_name_en
    return variant ? `${name} (${variant})` : name
  }
  const addressStr = abroad
    ? `${fullAddr.street}, ${fullAddr.city}, ${fullAddr.country}`
    : fullAddr
    ? `Area: ${fullAddr.area || ''}, Block: ${fullAddr.block || ''}, Street: ${fullAddr.street || ''}, Building: ${fullAddr.building || ''}${fullAddr.city ? `, City: ${fullAddr.city}` : ''}${fullAddr.label ? ` (${fullAddr.label})` : ''}`
    : ''

  const upayBody: Record<string, unknown> = {
    products: orderItems.map((i) => ({
      name: lineName(i),
      description: `Order #${orderId}`,
      price: Number(i.unit_price),
      quantity: i.quantity,
    })),
    order: {
      id: String(orderId),
      reference: `ORDER-${orderId}`,
      description: `AlBahar Perfumes order #${orderId}${addressStr ? ` — ${addressStr}` : ''}`,
      currency: 'KWD',
      amount: Number(order.total),
    },
    language,
    reference: { id: paymentReference },
    customer: { uniqueId: String(user.id), name: isGuest ? guest_name || 'Guest' : user.name_en || user.name_ar, email: user.email, mobile: customerPhone },
    returnUrl: `${SERVER_URL}/api/payment/return?order_id=${orderId}&sig=${signOrderId(orderId)}`,
    cancelUrl: `${SERVER_URL}/api/payment/cancel?order_id=${orderId}&sig=${signOrderId(orderId)}`,
    notificationUrl: `${SERVER_URL}/api/payment/webhook`,
  }

  // KNET only takes Kuwaiti cards, so ask for the card page. A Kuwaiti card that pays anyway is still a valid payment.
  if (abroad) upayBody.paymentGateway = { src: 'cc' }

  if (addressStr) {
    upayBody.customerExtraData = JSON.stringify(foreign?.data ?? db.prepare('SELECT * FROM addresses WHERE id=? AND user_id=?').get(result.addressId, user.id))
  }

  const upayResult = await upayCharge(upayBody)
  if (upayResult) {
    const updated = db.prepare(`UPDATE orders SET upi_session_id = ?
      WHERE id = ? AND status = 'placed' AND upi_status = 'pending'`).run(upayResult.session_id, orderId)
    if (!updated.changes) return void res.status(409).json({ ok: false, error: 'FAILED' })
    res.json({ ok: true, data: { url: upayResult.url, order_id: orderId } })
  } else {
    try {
      const rollback = db.transaction(() => {
        const updated = db.prepare("UPDATE orders SET upi_status = 'gateway_error' WHERE id = ? AND status = 'placed' AND upi_status = 'pending'").run(orderId)
        if (updated.changes) {
          changeOrder(orderId, { status: 'cancelled' }, 'system')
          restoreStock(orderId)
        }
      })
      rollback()
    } catch (rollbackErr) {
      console.error('Rollback failed after gateway error:', rollbackErr)
    }
    res.status(502).json({ ok: false, error: 'Payment gateway unreachable' })
  }
})

export default router
