import { Router } from 'express'
import { getDb } from '../db/index.js'
import { requirePermission } from '../middleware/auth.js'
import { cancelDelivery, retryDelivery, getBranches, getDelivery, getWallet, estimateFee } from '../lib/armada.js'
import { getSettings } from '../lib/settings.js'
import { changeOrder, releaseBooking } from '../lib/orderState.js'
import type { BranchKey } from '../lib/armada.js'
import { sendWhatsAppNotification } from '../lib/whatsapp.js'
import { getAreaNames, getAreaData } from '../lib/kuwaitAddressData.js'
import { bookDelivery, deliveryAddress } from '../lib/autoDispatch.js'

const router = Router()
export const adminDeliveryRoutes = Router()

const processedWebhooks = new Set<string>()
const DELIVERY_STEPS = ['pending', 'dispatched', 'accepted', 'waiting_pack', 'en_route', 'completed']
const TERMINAL = ['completed', 'failed', 'canceled']

function currentStep(order: Record<string, unknown>) {
  const delivery = Math.max(Number(order.delivery_progress ?? -1), DELIVERY_STEPS.indexOf(String(order.delivery_status)))
  if (order.status === 'dispatched') return Math.max(delivery, DELIVERY_STEPS.indexOf('en_route'))
  return delivery
}

// Older orders can already have a courier while still confirmed. Account for
// missed events in order, without allowing arbitrary jumps in staff actions.
function advanceDelivery(id: number, current: unknown, status: string, staffId?: number) {
  if (!['confirmed', 'packed', 'dispatched'].includes(String(current))) return
  if (current === 'confirmed' && ['failed', 'en_route', 'completed'].includes(status)) {
    changeOrder(id, { status: 'packed' }, 'armada')
  }
  if (status === 'en_route' || status === 'completed') changeOrder(id, { status: 'dispatched' }, 'armada')
  if (status === 'completed') changeOrder(id, { status: 'delivered' }, 'armada')
  if (status === 'failed') changeOrder(id, { status: 'delivery_failed' }, 'armada')
  if (status === 'canceled') releaseBooking(id, staffId)
}

// Some older rows store Armada's internal id. Replace it only when a lookup
// ties that exact id to the public code for subsequent requests.
function verifiedCode(live: Record<string, unknown>, stored: string) {
  if (typeof live.code !== 'string' || !live.code.trim()) return null
  return live.code === stored || live.id === stored ? live.code : null
}

// Only apply a provider response to the attempt and state that initiated it.
function reconcileDelivery(order: Record<string, unknown>, code: string, status: string, trackingLink?: string | null, staffId?: number) {
  const db = getDb()
  return db.transaction(() => {
    const updated = db.prepare(`UPDATE orders SET delivery_id = ?, delivery_status = ?,
      delivery_progress = max(delivery_progress, ?), delivery_tracking_url = COALESCE(?, delivery_tracking_url)
      WHERE id = ? AND delivery_id IS ? AND delivery_retry_attempt = ? AND delivery_status IS ? AND status = ?`)
      .run(code, status, Math.max(currentStep(order), DELIVERY_STEPS.indexOf(status)), trackingLink ?? null,
        order.id, order.delivery_id, order.delivery_retry_attempt, order.delivery_status, order.status)
    if (updated.changes) advanceDelivery(Number(order.id), order.status, status, staffId)
    return updated.changes > 0
  })()
}

adminDeliveryRoutes.post('/delivery/dispatch', requirePermission('pack_and_book_courier'), async (req, res) => {
  const { order_id, branch_key } = req.body as { order_id?: number; branch_key?: string }

  if (!order_id || typeof order_id !== 'number') {
    res.status(400).json({ ok: false, error: 'order_id required' })
    return
  }

  const providedBranchKey = branch_key as string | undefined
  if (providedBranchKey && !['fahad', 'qurain', 'bneid'].includes(providedBranchKey)) {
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

  if (order.status !== 'confirmed') {
    res.status(400).json({ ok: false, error: 'Order must be confirmed before dispatch' })
    return
  }

  if (order.upi_status !== 'paid') {
    res.status(400).json({ ok: false, error: 'Order must be paid before dispatch' })
    return
  }

  if (order.delivery_id) {
    res.status(409).json({ ok: false, error: 'Delivery already booked or awaiting confirmation' })
    return
  }

  const address = deliveryAddress(order)
  if (!address?.phone && !order.phone) {
    res.status(400).json({ ok: false, error: 'Customer has no phone number — cannot dispatch delivery' })
    return
  }

  // Orders whose auto-dispatch failed have no branch yet; use the same default.
  const resolvedBranch = providedBranchKey || (order.delivery_branch as string | null) || process.env.ARMADA_DEFAULT_BRANCH || 'qurain'
  if (!resolvedBranch || !['fahad', 'qurain', 'bneid'].includes(resolvedBranch)) {
    res.status(400).json({ ok: false, error: 'No pickup branch selected — set delivery branch first' })
    return
  }

  const customerName = (order.name_en as string) || 'Unknown'
  const customerPhone = address?.phone || String(order.phone)
  const total = Number(order.total)
  if (!address) {
    res.status(400).json({ ok: false, error: 'Missing delivery address' })
    return
  }

  const delivery = await bookDelivery({
    orderId: order_id,
    branchKey: resolvedBranch as BranchKey,
    customerName,
    customerPhone,
    amount: total,
    address,
  })

  if (delivery === 'unknown' || delivery === 'busy') {
    res.status(409).json({ ok: false, error: 'Check this booking with Armada before requesting another driver' })
    return
  }
  if (!delivery) {
    res.status(502).json({ ok: false, error: 'Failed to create delivery with Armada' })
    return
  }

  const branch = getBranches().find((b) => b.key === resolvedBranch)

  const chargedFee = Number(order.shipping_fee ?? 0)
  const realFee = Number(delivery.deliveryFee ?? 0)
  if (realFee - chargedFee > 0.1) {
    console.warn(
      `⚠️  Delivery fee shortfall on order ${order_id}: charged ${chargedFee.toFixed(3)} KWD, ` +
      `actual Armada fee ${realFee.toFixed(3)} KWD (shortfall ${(realFee - chargedFee).toFixed(3)} KWD).`
    )
  }

  void sendWhatsAppNotification(
    `🚚 تم إرسال الطلب #${order_id} للتوصيل من فرع ${branch?.name || resolvedBranch}\n` +
    `كود التوصيل: ${delivery.code}\n` +
    `رابط التتبع: ${delivery.trackingLink}`
  )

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

adminDeliveryRoutes.post('/delivery/cancel', requirePermission('cancel_orders'), async (req, res) => {
  const { order_id, reason } = req.body as { order_id?: number; reason?: string }

  if (!order_id || typeof order_id !== 'number') {
    res.status(400).json({ ok: false, error: 'order_id required' })
    return
  }

  const db = getDb()
  const order = db.prepare('SELECT id, status, delivery_id, delivery_status, delivery_retry_attempt FROM orders WHERE id = ?').get(order_id) as Record<string, unknown> | undefined

  if (!order) {
    res.status(404).json({ ok: false, error: 'Order not found' })
    return
  }

  const deliveryId = order.delivery_id as string | undefined
  if (!deliveryId) {
    res.status(400).json({ ok: false, error: 'No delivery dispatched for this order' })
    return
  }

  const deliveryStatus = order.delivery_status as string
  if (deliveryId === 'reserving' || !['confirmed', 'packed'].includes(String(order.status)) ||
      !['pending', 'dispatched', 'accepted', 'waiting_pack', 'retry_unknown', 'retry_queued'].includes(deliveryStatus)) {
    res.status(409).json({ ok: false, error: 'Delivery cannot be cancelled in its current state' })
    return
  }

  let code = deliveryId
  if (/^[a-f0-9]{24}$/i.test(deliveryId)) {
    const live = await getDelivery(deliveryId)
    const resolved = live && verifiedCode(live, deliveryId)
    if (!resolved || !live || typeof live.status !== 'string') {
      res.status(409).json({ ok: false, error: 'Could not verify this delivery with Armada' })
      return
    }
    if (live.status === 'completed' || live.status === 'canceled') {
      reconcileDelivery(order, resolved, live.status)
      res.status(409).json({ ok: false, error: 'Delivery already closed' })
      return
    }
    const unchanged = db.prepare(`SELECT 1 FROM orders WHERE id = ? AND delivery_id = ?
      AND delivery_retry_attempt = ? AND delivery_status = ? AND status = ?`)
      .get(order.id, deliveryId, order.delivery_retry_attempt, deliveryStatus, order.status)
    if (live.status === 'failed' || !unchanged) {
      res.status(409).json({ ok: false, error: 'Delivery changed during cancellation' })
      return
    }
    code = resolved
  }

  const cancelled = await cancelDelivery(code, reason || 'Cancelled by admin')
  if (!cancelled.ok) {
    res.status(502).json({ ok: false, error: cancelled.error || 'Failed to cancel delivery with Armada' })
    return
  }

  if (!reconcileDelivery(order, code, 'canceled', null, req.user!.id)) {
    res.status(409).json({ ok: false, error: 'Delivery changed during cancellation' })
    return
  }
  res.json({ ok: true, data: null })
})

adminDeliveryRoutes.post('/delivery/retry', requirePermission('pack_and_book_courier'), async (req, res) => {
  const { order_id } = req.body as { order_id?: number }

  if (!order_id || typeof order_id !== 'number') {
    res.status(400).json({ ok: false, error: 'order_id required' })
    return
  }

  const db = getDb()
  const order = db.prepare('SELECT id, status, delivery_id, delivery_status, delivery_retry_attempt FROM orders WHERE id = ?').get(order_id) as Record<string, unknown> | undefined

  if (!order) {
    res.status(404).json({ ok: false, error: 'Order not found' })
    return
  }

  const deliveryId = order.delivery_id as string | undefined
  if (!deliveryId) {
    res.status(400).json({ ok: false, error: 'No delivery dispatched for this order' })
    return
  }

  if (deliveryId === 'reserving' || order.status !== 'confirmed' || order.delivery_status !== 'failed') {
    res.status(409).json({ ok: false, error: 'Can only retry failed deliveries' })
    return
  }

  const live = await getDelivery(deliveryId)
  const code = live && verifiedCode(live, deliveryId)
  if (!code || typeof live?.status !== 'string' || !live.status) {
    res.status(409).json({ ok: false, error: 'Could not verify this delivery with Armada' })
    return
  }
  if (live.status !== 'failed') {
    reconcileDelivery(order, code, live.status)
    res.status(409).json({ ok: false, error: `Cannot retry. Delivery status is ${live.status}` })
    return
  }

  const claim = db.prepare(`UPDATE orders SET delivery_id = ?, delivery_status = 'retrying', delivery_retry_attempt = delivery_retry_attempt + 1
    WHERE id = ? AND delivery_id = ? AND status = 'confirmed' AND delivery_status = 'failed'
    AND delivery_retry_attempt = ?`).run(code, order_id, deliveryId, order.delivery_retry_attempt)
  if (!claim.changes) {
    res.status(409).json({ ok: false, error: 'Delivery changed during retry' })
    return
  }
  const retried = await retryDelivery(code)
  const result = retried.ok ? 'retry_queued' : retried.uncertain ? 'retry_unknown' : 'failed'
  db.prepare(`UPDATE orders SET delivery_status = ? WHERE id = ? AND delivery_id = ?
    AND delivery_status = 'retrying' AND delivery_retry_attempt = ?`)
    .run(result, order_id, code, Number(order.delivery_retry_attempt) + 1)
  if (!retried.ok) {
    res.status(502).json({ ok: false, error: retried.error || 'Failed to retry delivery with Armada' })
    return
  }

  void sendWhatsAppNotification(`🔄 إعادة إرسال الطلب #${order_id} للتوصيل بعد فشل المحاولة السابقة`)
  res.json({ ok: true, data: null })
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
      latitude: inlineAddr.latitude,
      longitude: inlineAddr.longitude,
    }
  } else {
    res.status(400).json({ ok: false, error: 'Provide address_id (logged in) or address { area, street }' })
    return
  }

  const fee = await estimateFee({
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
  if (!wallet && (typeof code !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(code) || code === 'reserving')) return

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

async function verifyDelivery(code: string, reported: unknown, hintedId: unknown) {
  const db = getDb()
  let order = db.prepare('SELECT * FROM orders WHERE delivery_id = ?').get(code) as Record<string, unknown> | undefined
  const legacyOrder = !order && typeof hintedId === 'string' && /^[a-f0-9]{24}$/i.test(hintedId)
    ? db.prepare('SELECT * FROM orders WHERE delivery_id = ?').get(hintedId) as Record<string, unknown> | undefined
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
    order = db.prepare('SELECT * FROM orders WHERE delivery_id IN (?, ?)').get(code, legacy) as Record<string, unknown> | undefined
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
    const reference = typeof source.reference === 'string' && source.reference.match(/^ALB-(\d+)$/)
    if (!order && reference) {
      order = db.prepare("SELECT * FROM orders WHERE id = ? AND delivery_id = 'reserving' AND status = 'confirmed' AND upi_status = 'paid'")
        .get(Number(reference[1])) as Record<string, unknown> | undefined
    }
  }
  if (!order) return
  if (source.reference && source.reference !== `ALB-${order.id}`) {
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
  if (step >= 0 && step < currentStep(order)) return

  const logistics = source.logistics as { tracking_url?: string } | undefined
  const link = logistics?.tracking_url || source.trackingLink
  const trackingLink = typeof link === 'string' && link ? link : null
  if (!reconcileDelivery(order, code, newDeliveryStatus, trackingLink)) {
    // Only replay forward progress on the same attempt after a concurrent update.
    if (step < 0) return
    const latest = db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id) as Record<string, unknown> | undefined
    if (!latest || latest.delivery_retry_attempt !== order.delivery_retry_attempt ||
        (latest.delivery_id !== code && latest.delivery_id !== order.delivery_id) ||
        !['confirmed', 'packed', 'dispatched'].includes(String(latest.status)) ||
        TERMINAL.includes(String(latest.delivery_status)) || step <= currentStep(latest)) return
    if (!reconcileDelivery(latest, code, newDeliveryStatus, trackingLink)) return
    order = latest
  }

  // Only notify on an actual change, so one transition reported under both
  // topics doesn't message the merchant twice.
  if (newDeliveryStatus === order.delivery_status) return
  if (newDeliveryStatus === 'en_route') {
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
