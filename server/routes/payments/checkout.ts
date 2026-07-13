import { Router } from 'express'
import { getDb } from '../../db/index.js'
import { createOrder } from '../../lib/createOrder.js'
import { UPAY_API_KEY, SERVER_URL, signOrderId, upayCharge } from './core.js'
import { restoreStock } from '../../lib/inventory.js'
import { estimateFee } from '../../lib/armada.js'

const router = Router()

router.post('/checkout', async (req, res) => {
  const { items, coupon_code, notes, address_id, guest_email, guest_name } = req.body
  const isGuest = !req.user

  if (!items || !Array.isArray(items) || items.length === 0) {
    res.status(400).json({ ok: false, error: 'Items required' })
    return
  }
  const sanitizedItems: Array<{ product_id: number; variant_id?: number; quantity: number }> = []
  for (const item of items) {
    if (typeof item.quantity !== 'number' || item.quantity < 1 || typeof item.product_id !== 'number') {
      res.status(400).json({ ok: false, error: 'Invalid item data' })
      return
    }
    sanitizedItems.push({ product_id: item.product_id, quantity: item.quantity, ...(item.variant_id ? { variant_id: item.variant_id } : {}) })
  }

  if (!UPAY_API_KEY) {
    res.status(500).json({ ok: false, error: 'Payment gateway not configured' })
    return
  }

  const address = req.body.address as { street: string; city: string; area: string; block?: string; building?: string; label?: string; latitude?: number; longitude?: number } | undefined

  if (!address_id && typeof address_id !== 'number' && !address?.street) {
    res.status(400).json({ ok: false, error: 'Delivery address is required' })
    return
  }

  const db = getDb()

  let userId: number | null = req.user?.id ?? null
  let userLocale = 'en'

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
    // BUG FIX: this used to require `block` too, which broke checkout
    // outright (400 error) for addresses picked via the new Nominatim
    // search — it very often can't determine a block number, and the UI
    // already made that field optional/manual. Block is no longer
    // mandatory; area (+ ideally coordinates) is enough to get a real
    // delivery fee estimate.
    if (!address.area) {
      res.status(400).json({ ok: false, error: 'Street and area are required' })
      return
    }
    const hasCoords = typeof address.latitude === 'number' && typeof address.longitude === 'number'
    const result = db.prepare(
      'INSERT INTO addresses (user_id, label, street, city, area, block, building, latitude, longitude, is_default) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      userId, address.label || null, address.street, address.city || 'Kuwait', address.area,
      address.block || null, address.building || null,
      hasCoords ? address.latitude : null, hasCoords ? address.longitude : null, 1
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

  const sanitizedPhone = req.body.phone ? (req.body.phone.startsWith('+') ? req.body.phone : '+965' + req.body.phone) : undefined
  if (sanitizedPhone && userId) {
    const currentUser = db.prepare('SELECT phone FROM users WHERE id = ?').get(userId) as { phone: string | null }
    if (!currentUser.phone) {
      db.prepare('UPDATE users SET phone = ? WHERE id = ?').run(sanitizedPhone, userId)
    }
  }

  let actualDeliveryFee = Number(process.env.DELIVERY_FEE) || 0
  if (fullAddr) {
    const estimated = await estimateFee({
      address: {
        area: fullAddr.area as string,
        block: fullAddr.block as string,
        street: fullAddr.street as string,
        building: fullAddr.building as string,
        latitude: fullAddr.latitude as number | undefined,
        longitude: fullAddr.longitude as number | undefined,
      },
    })
    if (estimated !== null) {
      actualDeliveryFee = estimated
    } else {
      console.warn(`Armada estimate failed for order address (order not yet created) — charging the flat DELIVERY_FEE fallback (${actualDeliveryFee} KWD) for address_id=${effectiveAddressId}`)
    }
  }

  let orderId: number | undefined
  try {
    const result = createOrder({ userId: userId!, items: sanitizedItems, couponCode: coupon_code, notes, addressId: effectiveAddressId, shippingFee: actualDeliveryFee })
    orderId = result.orderId
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Order creation failed'
    res.status(400).json({ ok: false, error: msg })
    return
  }

  db.prepare("UPDATE orders SET upi_status = 'pending' WHERE id = ?").run(orderId)

  const order = db.prepare(`SELECT o.*, u.name_ar as user_name_ar, u.name_en as user_name_en, u.email as user_email
    FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?`).get(orderId) as Record<string, unknown>

  const user = db.prepare('SELECT name_ar, name_en, email, phone, locale FROM users WHERE id = ?').get(userId) as {
    name_ar: string; name_en: string; email: string; phone: string | null; locale: string
  }

  const orderItems = db.prepare(
    'SELECT oi.quantity, oi.unit_price, p.name_en, p.name_ar FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ?'
  ).all(orderId) as { name_en: string; name_ar: string; quantity: number; unit_price: number }[]

  const useAr = userLocale === 'ar'
  const customerPhone = user.phone ? `+${user.phone.replace(/[^\d]/g, '')}` : ''

  const addressStr = fullAddr
    ? `Area: ${fullAddr.area || ''}, Block: ${fullAddr.block || ''}, Street: ${fullAddr.street || ''}, Building: ${fullAddr.building || ''}${fullAddr.city ? `, City: ${fullAddr.city}` : ''}${fullAddr.label ? ` (${fullAddr.label})` : ''}`
    : ''

  const idempotencyKey = `ALB-${orderId}-${Date.now()}`
  const upayBody: Record<string, unknown> = {
    products: orderItems.map((i) => ({
      name: useAr ? i.name_ar : i.name_en,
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
    reference: { id: idempotencyKey },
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
        db.prepare("UPDATE orders SET upi_status = 'gateway_error' WHERE id = ?").run(orderId)
        restoreStock(orderId)
      })
      rollback()
    } catch (rollbackErr) {
      console.error('Rollback failed after gateway error:', rollbackErr)
    }
    res.status(502).json({ ok: false, error: 'Payment gateway unreachable' })
  }
})

export default router
