import { Router } from 'express'
import { getDb } from '../db/index.js'
import { requirePermission } from '../middleware/auth.js'
import { getDelivery, getWallet, estimateFee, isDeliveryCode } from '../lib/armada.js'
import { getSettings } from '../lib/settings.js'
import type { BranchKey } from '../lib/armada.js'
import { sendWhatsAppNotification } from '../lib/whatsapp.js'
import { getAreaNames, getAreaData, isKuwaitAddress, namesAnotherCountry } from '../lib/kuwaitAddressData.js'
import { matchesCourierRevision } from '../lib/orderState.js'
import { bookDelivery, deliveryAddress, currentStep, reconcileDelivery, DELIVERY_STEPS, TERMINAL } from '../lib/booking.js'

const router = Router()
export const adminDeliveryRoutes = Router()

const processedWebhooks = new Set<string>()

adminDeliveryRoutes.post('/delivery/check', requirePermission('pack_and_book_courier'), async (req, res) => {
  const { order_id, code } = req.body
  if (!Number.isSafeInteger(order_id) || !isDeliveryCode(code)) {
    return void res.status(400).json({ ok: false, error: 'Invalid order or courier code' })
  }
  const db = getDb()
  const order = db.prepare("SELECT * FROM orders WHERE id=? AND country='KW' AND delivery_id='reserving' AND status='confirmed'").get(order_id) as Record<string, unknown> | undefined
  const live = order && await getDelivery(code)
  if (!order || !live || live.code !== code || typeof live.status !== 'string' || !live.status ||
      live.reference !== (order.booking_reference ?? `ALB-${order_id}`) || !reconcileDelivery(order, code, live.status, trackingUrl(live))) {
    return void res.status(409).json({ ok: false, error: 'Could not confirm this booking with Armada' })
  }
  res.json({ ok: true, data: null })
})

// Recovers an update whose webhook never arrived, through the same checks as the webhook.
adminDeliveryRoutes.post('/delivery/refresh', requirePermission('pack_and_book_courier'), async (req, res) => {
  const { order_id } = req.body ?? {}
  if (!Number.isSafeInteger(order_id)) return void res.status(400).json({ ok: false, error: 'order_id required' })
  const read = () => getDb().prepare("SELECT status, delivery_id, delivery_status, booking_reference FROM orders WHERE id=? AND country='KW'").get(order_id) as
    { status: string; delivery_id: string | null; delivery_status: string | null; booking_reference: string | null } | undefined
  const before = read()
  if (!before || !isDeliveryCode(before.delivery_id) || !['confirmed', 'packed', 'dispatched'].includes(before.status) ||
      ['failed', 'canceled'].includes(String(before.delivery_status))) {
    return void res.status(409).json({ ok: false, error: 'No active courier booking' })
  }
  try {
    const stored = before.delivery_id
    let code = stored
    // Legacy bookings store an internal ID. Find its public code first, as cancellation does.
    if (/^[a-f0-9]{24}$/i.test(stored)) {
      const live = await getDelivery(stored)
      if (!live || !isDeliveryCode(live.code) || (live.id && live.id !== stored) ||
          (live.reference && live.reference !== (before.booking_reference ?? `ALB-${order_id}`))) throw new Error(`Cannot verify legacy Armada booking for order ${order_id}`)
      code = live.code
    }
    await verifyDelivery(code, undefined, stored, order_id)
  } catch (error) {
    console.warn('Armada status check failed', { order_id, reason: error instanceof Error ? error.message : 'Unknown error' })
    return void res.status(502).json({ ok: false, error: 'ARMADA_UNCONFIRMED' })
  }
  const after = read()!
  res.json({ ok: true, data: {
    changed: after.status !== before.status || after.delivery_status !== before.delivery_status, delivery_status: after.delivery_status,
  } })
})

// Armada cannot search by reference. A missing code alone is never proof that
// creation failed. Staff must confirm absence with Armada for this attempt.
adminDeliveryRoutes.post('/delivery/confirm-absent', requirePermission('pack_and_book_courier'), (req, res) => {
  const { order_id, reference, note } = req.body ?? {}
  if (!Number.isSafeInteger(order_id) || typeof reference !== 'string' || !reference ||
      typeof note !== 'string' || !note.trim() || note.length > 500) {
    return void res.status(400).json({ ok: false, error: 'Order, booking reference and confirmation details required' })
  }
  const db = getDb()
  const released = db.transaction(() => {
    const result = db.prepare(`UPDATE orders SET delivery_id=NULL, delivery_status=NULL, booking_staff_id=NULL, booking_reference=NULL
      WHERE id=? AND status='confirmed' AND delivery_id='reserving' AND delivery_status='booking_unknown'
        AND COALESCE(booking_reference, 'ALB-' || id)=?`).run(order_id, reference)
    if (!result.changes) return false
    db.prepare(`INSERT INTO admin_audit (admin_id, action, target_type, target_id, details)
      VALUES (?, 'confirm_booking_absent', 'order', ?, ?)`).run(req.user!.id, order_id, JSON.stringify({ reference, note: note.trim() }))
    return true
  })()
  if (!released) return void res.status(409).json({ ok: false, error: 'Booking changed or still in progress' })
  res.json({ ok: true, data: null })
})

function trackingUrl(source: Record<string, unknown>) {
  const logistics = source.logistics as { tracking_url?: string } | undefined
  const link = logistics?.tracking_url || source.trackingLink
  return typeof link === 'string' && /^https:\/\//i.test(link) ? link : null
}

adminDeliveryRoutes.post('/delivery/dispatch', requirePermission('pack_and_book_courier'), async (req, res) => {
  const { order_id, branch_key } = req.body as { order_id?: number; branch_key?: string }

  if (!order_id || typeof order_id !== 'number') {
    res.status(400).json({ ok: false, error: 'order_id required' })
    return
  }

  const providedBranchKey = branch_key as string | undefined
  if (!providedBranchKey || !['fahad', 'qurain', 'bneid'].includes(providedBranchKey)) {
    res.status(400).json({ ok: false, error: 'branch_key must be fahad, qurain, or bneid' })
    return
  }

  const db = getDb()
  const order = db.prepare(
    "SELECT o.*, u.name_en, u.phone, a.street, a.city, a.area, a.block, a.building, a.floor, a.apartment, a.latitude, a.longitude FROM orders o JOIN users u ON u.id = o.user_id LEFT JOIN addresses a ON a.id = o.address_id WHERE o.id = ?"
  ).get(order_id) as Record<string, unknown> | undefined

  if (!order) {
    res.status(404).json({ ok: false, error: 'Order not found' })
    return
  }

  if (order.country !== 'KW') return void res.status(409).json({ ok: false, error: 'Ship this order with Pack N Move' })

  // The branch was chosen for the attempt staff saw. A later attempt needs its own choice.
  const revision = req.get('If-Match')
  if (revision !== undefined && !matchesCourierRevision(order, revision)) {
    res.status(412).json({ ok: false, error: 'STALE_ORDER' })
    return
  }

  const collectCash = order.payment_method === 'cash_on_delivery' && order.payment_status === 'pending'
  if (order.status !== 'confirmed' || (!collectCash && order.payment_status !== 'paid') || order.upi_status === 'refund_pending') {
    res.status(400).json({ ok: false, error: 'Order must be confirmed before dispatch' })
    return
  }

  if (order.delivery_id && !['failed', 'canceled'].includes(String(order.delivery_status))) {
    res.status(409).json({ ok: false, error: 'Delivery already booked or awaiting confirmation' })
    return
  }

  const address = deliveryAddress(order)
  if (!address?.phone && !order.phone) {
    res.status(400).json({ ok: false, error: 'Customer has no phone number — cannot dispatch delivery' })
    return
  }

  const customerPhone = address?.phone || String(order.phone)
  const total = Number(order.total)
  if (!address) {
    res.status(400).json({ ok: false, error: 'Missing delivery address' })
    return
  }

  const recipient = 'recipient' in address && typeof address.recipient === 'string' && address.recipient
  const delivery = await bookDelivery({
    orderId: order_id,
    branchKey: providedBranchKey as BranchKey,
    customerName: recipient || (order.name_en as string) || 'Unknown',
    customerPhone,
    amount: total,
    address,
  }, req.user!.id)

  if (delivery === 'unknown' || delivery === 'busy') {
    res.status(409).json({ ok: false, error: 'Check this booking with Armada before requesting another driver' })
    return
  }
  if ('error' in delivery) {
    res.status(502).json({ ok: false, error: delivery.error })
    return
  }

  res.json({
    ok: true,
    data: {
      delivery_id: delivery.id,
      tracking_url: delivery.trackingLink,
      fee: delivery.deliveryFee,
      code: delivery.code,
    },
  })
})

router.post('/delivery/estimate', async (req, res) => {
  const { address_id, address: inlineAddr, branch_key } = req.body

  const db = getDb()
  let address: Record<string, unknown> | undefined

  if (address_id && req.user) {
    address = db.prepare(
      'SELECT * FROM addresses WHERE id = ? AND user_id = ?'
    ).get(Number(address_id), req.user.id) as Record<string, unknown> | undefined
    if (!address) {
      res.status(404).json({ ok: false, error: 'Address not found' })
      return
    }
  } else if (inlineAddr?.area) {
    address = {
      area: inlineAddr.area,
      block: inlineAddr.block || '',
      street: inlineAddr.street,
      building: inlineAddr.building || '',
      city: inlineAddr.city || 'Kuwait',
      country: inlineAddr.country,
      country_code: inlineAddr.country_code,
      latitude: inlineAddr.latitude,
      longitude: inlineAddr.longitude,
    }
  } else {
    res.status(400).json({ ok: false, error: 'Provide address_id (logged in) or address { area, street }' })
    return
  }

  // Armada only delivers in Kuwait, so it never receives an address abroad.
  const fee = namesAnotherCountry(address) ? null : await estimateFee({
    branchKey: branch_key,
    address: {
      area: address.area as string,
      block: address.block as string,
      street: address.street as string,
      building: address.building as string,
      latitude: address.latitude as number | undefined,
      longitude: address.longitude as number | undefined,
    },
  })

  res.json({
    ok: true,
    data: {
      fee: fee ?? getSettings().deliveryFee,
      kuwait_address: isKuwaitAddress(address),
      is_estimate: fee !== null,
      is_fallback: fee === null,
    },
  })
})

router.get('/delivery/areas', (_req, res) => {
  res.json({ ok: true, data: getAreaNames() })
})

router.get('/delivery/area/:areaName', (req, res) => {
  const data = getAreaData(req.params.areaName)
  if (!data) {
    res.status(404).json({ ok: false, error: 'Area not found' })
    return
  }
  res.json({ ok: true, data })
})

router.post('/delivery/webhook', async (req, res) => {
  const webhookSecret = process.env.ARMADA_WEBHOOK_SECRET
  if (webhookSecret) {
    const provided = (req.headers['x-armada-webhook-secret'] || req.headers['X-ARMADA-WEBHOOK-SECRET']) as string | undefined
    if (provided !== webhookSecret) {
      console.warn('Armada webhook rejected: invalid or missing secret')
      res.status(401).json({ error: 'Unauthorized' })
      return
    }
  }

  res.sendStatus(200)

  const topic = req.get('x-armada-webhook-topic')
  const id = req.get('x-armada-webhook-id')
  if (!id || !topic) return
  const location = topic === 'order.location.updated'
  const wallet = topic === 'wallet.balance_low'
  if (!wallet && !location && topic !== 'order.updated' && !topic.startsWith('delivery.')) return
  const code = req.body?.code
  if (!wallet && !isDeliveryCode(code)) return

  // Location notifications may reuse an ID. Failed lookups must remain retryable.
  const key = `${topic}:${id}`
  if (!location) {
    if (processedWebhooks.has(key)) return
    processedWebhooks.add(key)
    if (processedWebhooks.size > 10000) {
      for (const old of [...processedWebhooks].slice(0, 500)) processedWebhooks.delete(old)
    }
  }
  try {
    if (wallet) {
      const current = await getWallet()
      if (!current) throw new Error('Wallet lookup failed')
      const { balance, threshold, currency } = current
      if (threshold !== null && balance < threshold) {
        await sendWhatsAppNotification(`⚠️ رصيد حساب أرمادا منخفض: ${balance.toFixed(3)} ${currency} (الحد الأدنى ${threshold.toFixed(3)} ${currency})`)
      }
      return
    }
    const reported = req.body?.status ?? (topic.startsWith('delivery.') ? topic.slice(9) : undefined)
    await verifyDelivery(code, reported, req.body?.id)
  } catch (error) {
    processedWebhooks.delete(key)
    console.warn('Armada webhook verification failed', { topic, reason: error instanceof Error ? error.message : 'Unknown error' })
  }
})

// A webhook has to find its order. Staff already chose one, so an answer about any other order changes nothing.
async function verifyDelivery(code: string, reported: unknown, hintedId: unknown, selectedId?: number) {
  const db = getDb()
  let order = db.prepare("SELECT * FROM orders WHERE delivery_id = ? AND country='KW'").get(code) as Record<string, unknown> | undefined
  const legacyOrder = !order && typeof hintedId === 'string' && /^[a-f0-9]{24}$/i.test(hintedId)
    ? db.prepare("SELECT * FROM orders WHERE delivery_id = ? AND country='KW'").get(hintedId) as Record<string, unknown> | undefined
    : undefined
  const source = await getDelivery(code)
  if (!source || source.code !== code || typeof source.status !== 'string' || !source.status) {
    const candidate = order ?? legacyOrder
    throw new Error(`Delivery lookup failed or returned a different delivery${candidate ? ` for order ${candidate.id}` : ''}`)
  }
  const newDeliveryStatus = source.status
  if (reported !== undefined && reported !== newDeliveryStatus) return
  // A callback reference alone cannot associate a delivery with an order.
  // The create response may have recorded the code while the GET was in flight.
  if (!order) {
    const legacy = typeof source.id === 'string' && /^[a-f0-9]{24}$/i.test(source.id) ? source.id : null
    order = db.prepare("SELECT * FROM orders WHERE delivery_id IN (?, ?) AND country='KW'").get(code, legacy) as Record<string, unknown> | undefined
    if (!order && legacyOrder) {
      // Some keys only return a code. Require the stored ID to resolve to that
      // same code independently, never associate the two from the callback.
      const stored = String(legacyOrder.delivery_id)
      const live = source.id ? null : await getDelivery(stored)
      if (!live || live.code !== code || live.status !== newDeliveryStatus ||
          (live.id && live.id !== stored) || (live.reference && live.reference !== `ALB-${legacyOrder.id}`)) {
        throw new Error(`Cannot verify legacy Armada association for order ${legacyOrder.id}. Check the delivery code in the dashboard.`)
      }
      order = legacyOrder
    }
    const reference = typeof source.reference === 'string' && source.reference.match(/^ALB-(\d+)(?:-\d+)?$/)
    if (!order && reference) {
      order = db.prepare("SELECT * FROM orders WHERE id = ? AND country='KW' AND delivery_id = 'reserving' AND status = 'confirmed'")
        .get(Number(reference[1])) as Record<string, unknown> | undefined
    }
  }
  if (selectedId !== undefined && order?.id !== selectedId) throw new Error(`Armada answered about a different booking than order ${selectedId}`)
  if (!order) return
  if (source.reference && source.reference !== (order.booking_reference ?? `ALB-${order.id}`)) {
    throw new Error(`Conflicting Armada reference for order ${order.id}. Check the delivery code in the dashboard.`)
  }
  const current = String(order.delivery_status || '')
  if (!['confirmed', 'packed', 'dispatched'].includes(String(order.status))) return
  if (current === 'completed' && newDeliveryStatus === 'completed') {
    reconcileDelivery(order, code, 'completed')
    return
  }
  if (TERMINAL.includes(current)) return
  if (current === newDeliveryStatus && order.delivery_id === code) return
  const unresolved = ['retrying', 'retry_unknown', 'retry_queued'].includes(current)
  if (unresolved && !DELIVERY_STEPS.includes(newDeliveryStatus) && newDeliveryStatus !== 'canceled') return
  const step = DELIVERY_STEPS.indexOf(newDeliveryStatus)
  // Saving the public code of a legacy booking may repeat a step, but never go back one.
  if (step >= 0 && (step < currentStep(order) || (step === currentStep(order) && order.delivery_id === code))) return

  const trackingLink = trackingUrl(source)
  if (!reconcileDelivery(order, code, newDeliveryStatus, trackingLink)) {
    // Only replay forward progress on the same attempt after a concurrent update.
    if (step < 0 && newDeliveryStatus !== 'failed') return
    const latest = db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id) as Record<string, unknown> | undefined
    if (!latest || latest.delivery_retry_attempt !== order.delivery_retry_attempt ||
        (latest.delivery_id !== code && latest.delivery_id !== order.delivery_id) ||
        !['confirmed', 'packed', 'dispatched'].includes(String(latest.status)) ||
        TERMINAL.includes(String(latest.delivery_status)) || (step >= 0 && step <= currentStep(latest))) return
    if (!reconcileDelivery(latest, code, newDeliveryStatus, trackingLink)) return
    order = latest
  }

  // Only notify on an actual change, so one transition reported under both
  // topics doesn't message the merchant twice.
  if (newDeliveryStatus === order.delivery_status) return
  if (newDeliveryStatus === 'en_route' && currentStep(order) < step) {
    const trackingUrl = trackingLink ?? (order.delivery_tracking_url as string | null)
    void sendWhatsAppNotification(
      `🚚 📦 الطلب #${order.id} في الطريق إليك!\n` +
      `تتبع السائق: ${trackingUrl || 'غير متوفر'}`
    )
  }
  if (newDeliveryStatus === 'completed') {
    void sendWhatsAppNotification(`✅ تم توصيل الطلب #${order.id} بنجاح`)
  }
  if (newDeliveryStatus === 'failed') {
    void sendWhatsAppNotification(`⚠️ تعذر توصيل الطلب #${order.id} — يرجى المراجعة في لوحة التحكم`)
  }
}

export default router
