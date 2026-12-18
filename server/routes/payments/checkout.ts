import { Router } from 'express'
import { randomUUID } from 'node:crypto'
import { getDb } from '../../db/index.js'
import { createOrder, validateOrderItems } from '../../lib/createOrder.js'
import { orderItemsFor } from '../../lib/orders.js'
import { UPAY_API_KEY, SERVER_URL, signOrderId, upayCharge } from './core.js'
import { restoreStock } from '../../lib/inventory.js'
import { changeOrder } from '../../lib/orderState.js'
import { estimateFee } from '../../lib/armada.js'
import { getSettings } from '../../lib/settings.js'
import { deliveryPhone } from '../../lib/refusals.js'
import { isKuwaitAddress } from '../../lib/kuwaitAddressData.js'
import { notifyConfirmedOrder } from '../../lib/paymentOrchestrator.js'

const router = Router()

router.post('/checkout', async (req, res) => {
  const { items, coupon_code, notes, address_id, guest_email, guest_name } = req.body
  const isGuest = !req.user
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

  if (!cash && !UPAY_API_KEY) {
    res.status(500).json({ ok: false, error: 'Payment gateway not configured' })
    return
  }

  const address = req.body.address as { street: string; city: string; area: string; block?: string; building?: string; label?: string; floor?: string; apartment?: string; latitude?: number; longitude?: number } | undefined

  if (address_id != null ? isGuest || !Number.isSafeInteger(address_id) || address_id < 1 : !address?.street) {
    res.status(400).json({ ok: false, error: 'Delivery address is required' })
    return
  }
  if (cash && !address_id && !isKuwaitAddress({ ...address, city: address?.city || 'Kuwait' })) {
    return void res.status(400).json({ ok: false, error: 'CASH_ADDRESS' })
  }

  const db = getDb()

  let userId: number | null = req.user?.id ?? null
  let userLocale: string

  if (isGuest) {
    if (!guest_email) {
      res.status(400).json({ ok: false, error: 'Email is required for guest checkout' })
      return
    }
    const existing = db.prepare('SELECT id, locale FROM users WHERE email = ?').get(guest_email) as { id: number; locale: string } | undefined
    if (existing) {
      userId = existing.id
      userLocale = existing.locale || 'en'
    } else {
      const result = db.prepare(
        'INSERT INTO users (email, name_en, name_ar, password_hash, role, locale) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(guest_email, guest_name || 'Guest', guest_name || 'ضيف', '', 'customer', 'en')
      userId = result.lastInsertRowid as number
      userLocale = 'en'
    }
  } else {
    const u = db.prepare('SELECT locale FROM users WHERE id = ?').get(req.user!.id) as { locale: string } | undefined
    userLocale = u?.locale || 'en'
  }

  let fullAddr: Record<string, unknown> | undefined
  let effectiveAddressId = address_id

  if (address?.street && !address_id) {
    if (!address.area) {
      res.status(400).json({ ok: false, error: 'Street and area are required' })
      return
    }
    const hasCoords = typeof address.latitude === 'number' && typeof address.longitude === 'number'
    const result = db.prepare(
      'INSERT INTO addresses (user_id, label, street, city, area, block, building, floor, apartment, latitude, longitude, is_default) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      userId, address.label || null, address.street, address.city || 'Kuwait', address.area,
      address.block || null, address.building || null, address.floor || null, address.apartment || null,
      hasCoords ? address.latitude : null, hasCoords ? address.longitude : null, 0
    )
    effectiveAddressId = result.lastInsertRowid as number
    fullAddr = db.prepare('SELECT * FROM addresses WHERE id = ?').get(effectiveAddressId) as Record<string, unknown> | undefined
  } else if (address_id && userId) {
    const addr = db.prepare('SELECT id FROM addresses WHERE id = ? AND user_id = ?').get(address_id, userId) as { id: number } | undefined
    if (!addr) {
      res.status(400).json({ ok: false, error: 'Invalid delivery address' })
      return
    }
    fullAddr = db.prepare('SELECT * FROM addresses WHERE id = ? AND user_id = ?').get(address_id, userId) as Record<string, unknown> | undefined
  }

  const user = db.prepare('SELECT name_ar, name_en, email, phone FROM users WHERE id = ?').get(userId) as {
    name_ar: string; name_en: string; email: string; phone: string | null
  }
  const customerPhone = deliveryPhone(req.body.phone || user.phone)
  if (cash && !/^\+[1-9]\d{7,14}$/.test(customerPhone)) {
    return void res.status(400).json({ ok: false, error: 'CASH_PHONE' })
  }

  let actualDeliveryFee: number | null = null
  if (fullAddr) {
    actualDeliveryFee = await estimateFee({
      address: {
        area: fullAddr.area as string,
        block: fullAddr.block as string,
        street: fullAddr.street as string,
        building: fullAddr.building as string,
        latitude: fullAddr.latitude as number | undefined,
        longitude: fullAddr.longitude as number | undefined,
      },
    })
  }

  let orderId: number | undefined
  try {
    const result = createOrder({ userId: userId!, items: sanitizedItems, couponCode: coupon_code, notes, addressId: effectiveAddressId,
      guestLocale: isGuest ? (req.body.locale === 'ar' || (req.body.locale !== 'en' && userLocale === 'ar') ? 'ar' : 'en') : undefined,
      shippingFee: actualDeliveryFee ?? getSettings().deliveryFee, checkout: { expectedTotal: req.body.expected_total, phone: customerPhone, method } })
    orderId = result.orderId
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Order creation failed'
    res.status(400).json({ ok: false, error: msg })
    return
  }

  if (cash) {
    notifyConfirmedOrder(orderId)
    return void res.json({ ok: true, data: { order_id: orderId, payment_method: method, sig: signOrderId(orderId) } })
  }

  const paymentReference = randomUUID().replaceAll('-', '')
  db.prepare("UPDATE orders SET upi_status = 'pending', upi_reference = ? WHERE id = ?").run(paymentReference, orderId)

  const order = db.prepare(`SELECT o.*, u.name_ar as user_name_ar, u.name_en as user_name_en, u.email as user_email
    FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?`).get(orderId) as Record<string, unknown>

  const orderItems = orderItemsFor<{
    product_name_en: string; product_name_ar: string; variant_name_en: string | null; variant_name_ar: string | null; quantity: number; unit_price: number
  }>(db, [orderId])

  const useAr = userLocale === 'ar'
  // Gateway line items are self-describing: the variant size rides along with
  // the product name.
  const lineName = (i: typeof orderItems[number]) => {
    const name = useAr ? i.product_name_ar : i.product_name_en
    const variant = useAr ? i.variant_name_ar : i.variant_name_en
    return variant ? `${name} (${variant})` : name
  }
  const addressStr = fullAddr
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
      description: `Al Bahar Perfumes order #${orderId}${addressStr ? ` — ${addressStr}` : ''}`,
      currency: 'KWD',
      amount: Number(order.total),
    },
    language: userLocale === 'ar' ? 'ar' : 'en',
    reference: { id: paymentReference },
    customer: { uniqueId: String(userId), name: user.name_en || user.name_ar, email: user.email, mobile: customerPhone },
    returnUrl: `${SERVER_URL}/api/payment/return?order_id=${orderId}&sig=${signOrderId(orderId)}`,
    cancelUrl: `${SERVER_URL}/api/payment/cancel?order_id=${orderId}&sig=${signOrderId(orderId)}`,
    notificationUrl: `${SERVER_URL}/api/payment/webhook`,
  }

  if (addressStr) {
    upayBody.customerExtraData = JSON.stringify(fullAddr)
  }

  const upayResult = await upayCharge(upayBody)
  if (upayResult) {
    db.prepare('UPDATE orders SET upi_session_id = ? WHERE id = ?').run(upayResult.session_id, orderId)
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
