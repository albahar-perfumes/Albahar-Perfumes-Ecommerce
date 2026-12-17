import { Router } from 'express'
import { getDb } from '../db/index.js'
import { requireAdmin } from '../middleware/auth.js'
import { cancelDelivery, retryDelivery, getBranches, getDelivery, estimateFee, fallbackDeliveryFee } from '../lib/armada.js'
import type { BranchKey } from '../lib/armada.js'
import { sendWhatsAppNotification } from '../lib/whatsapp.js'
import { getAreaNames, getAreaData } from '../lib/kuwaitAddressData.js'
import { bookDelivery, deliveryAddress } from '../lib/autoDispatch.js'

const router = Router()

const processedWebhooks = new Set<string>()
const DELIVERY_STEPS = ['pending', 'dispatched', 'accepted', 'waiting_pack', 'en_route', 'completed']
const TERMINAL = ['completed', 'failed', 'canceled']

function currentStep(order: Record<string, unknown>) {
  const delivery = DELIVERY_STEPS.indexOf(String(order.delivery_status))
  if (order.status === 'shipped') return Math.max(delivery, DELIVERY_STEPS.indexOf('en_route'))
  if (order.status === 'processing') return Math.max(delivery, DELIVERY_STEPS.indexOf('accepted'))
  return delivery
}

// Order status each Armada delivery status moves the order to (webhook).
const ORDER_STATUS_FOR_DELIVERY: Partial<Record<string, string>> = {
  accepted: 'processing',
  en_route: 'shipped',
  completed: 'delivered',
  failed: 'confirmed',
  canceled: 'confirmed',
}

// Some older rows store Armada's internal id. Replace it only when a lookup
// ties that exact id to the public code for subsequent requests.
function verifiedCode(live: Record<string, unknown>, stored: string) {
  if (typeof live.code !== 'string' || !live.code.trim()) return null
  return live.code === stored || live.id === stored ? live.code : null
}

// Only apply a provider response to the attempt and state that initiated it.
function reconcileDelivery(order: Record<string, unknown>, code: string, status: string, trackingLink?: string | null) {
  return getDb().prepare(`UPDATE orders SET delivery_id = ?, delivery_status = ?,
    status = COALESCE(?, status), delivery_tracking_url = COALESCE(?, delivery_tracking_url)
    WHERE id = ? AND delivery_id = ? AND delivery_retry_attempt = ? AND delivery_status = ? AND status = ?`)
    .run(code, status, ORDER_STATUS_FOR_DELIVERY[status] ?? null, trackingLink ?? null,
      order.id, order.delivery_id, order.delivery_retry_attempt, order.delivery_status, order.status).changes > 0
}

router.post('/delivery/dispatch', requireAdmin, async (req, res) => {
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

router.post('/delivery/cancel', requireAdmin, async (req, res) => {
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
  if (deliveryId === 'reserving' || !['confirmed', 'processing'].includes(String(order.status)) ||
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

  if (!reconcileDelivery(order, code, 'canceled')) {
    res.status(409).json({ ok: false, error: 'Delivery changed during cancellation' })
    return
  }
  res.json({ ok: true, data: null })
})

router.post('/delivery/retry', requireAdmin, async (req, res) => {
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
      fee: fee ?? fallbackDeliveryFee(),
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
  } else if (process.env.NODE_ENV === 'production') {
    console.warn('Armada webhook: ARMADA_WEBHOOK_SECRET not set — accepting all webhooks. Set ARMADA_WEBHOOK_SECRET in .env.')
  }

  res.sendStatus(200)

  const topic = req.headers['x-armada-webhook-topic'] as string | undefined
  const webhookId = req.headers['x-armada-webhook-id'] as string | undefined
  const body = req.body as Record<string, unknown>

  if (!webhookId) {
    console.warn(`Armada webhook ${topic ?? '(no topic)'} ignored: missing x-armada-webhook-id header`)
    return
  }
  if (processedWebhooks.has(webhookId)) return
  processedWebhooks.add(webhookId)

  if (processedWebhooks.size > 10000) {
    const entries = [...processedWebhooks]
    for (let i = 0; i < 500; i++) processedWebhooks.delete(entries[i])
  }

  if (topic === 'wallet.balance_low') {
    const balance = Number(body.balance)
    const threshold = Number(body.warning_balance_level ?? body.warningBalanceLevel)
    if (!Number.isNaN(balance) && !Number.isNaN(threshold)) {
      void sendWhatsAppNotification(
        `⚠️ رصيد حساب أرمادا منخفض: ${balance.toFixed(3)} KWD (الحد الأدنى ${threshold.toFixed(3)} KWD)`
      )
    }
    return
  }

  // Older orders may have stored the internal id instead of the delivery code.
  const code = typeof body.code === 'string' ? body.code : undefined
  const armadaId = typeof body.id === 'string' ? body.id : undefined
  const reference = typeof body.reference === 'string' ? body.reference : undefined
  const logPrefix = `Armada webhook ${topic ?? '(no topic)'} code=${code ?? '-'} id=${armadaId ?? '-'} ref=${reference ?? '-'} status=${String(body.status ?? '-')}`

  const db = getDb()
  let order = (code || armadaId)
    ? db.prepare('SELECT * FROM orders WHERE delivery_id IN (?, ?)').get(code ?? null, armadaId ?? null) as Record<string, unknown> | undefined
    : undefined

  const refOrderId = reference?.match(/^ALB-(\d+)$/)?.[1]
  if (!order && refOrderId) {
    order = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(refOrderId)) as Record<string, unknown> | undefined
    if (order?.delivery_id && order.delivery_id !== 'reserving') return
  }

  if (!order) {
    console.warn(`${logPrefix} → no matching order (content-type=${req.headers['content-type'] ?? '-'})`)
    return
  }
  console.warn(`${logPrefix} → order ${order.id}`)

  // Armada sends both `delivery.<status>` topics (per docs) and `order.updated`
  // (seen from the dashboard test), so the payload status wins and the topic
  // suffix is only a fallback.
  let newDeliveryStatus = typeof body.status === 'string' && body.status
    ? body.status
    : topic?.startsWith('delivery.') ? topic.slice('delivery.'.length) : undefined
  if (!newDeliveryStatus) return
  const current = String(order.delivery_status || '')
  if (['cancelled', 'delivered', 'expired'].includes(String(order.status))) return
  if (current === 'completed' && newDeliveryStatus === 'completed') {
    db.prepare("UPDATE orders SET status = 'delivered' WHERE id = ? AND delivery_status = 'completed'").run(order.id)
    return
  }
  if (TERMINAL.includes(current)) return
  const unresolved = ['retrying', 'retry_unknown', 'retry_queued'].includes(current)
  let verified: string | null = null
  let source = body
  if (Number(order.delivery_retry_attempt) > 0 && (unresolved || ['failed', 'canceled'].includes(newDeliveryStatus))) {
    // All attempts share a code. An old callback cannot establish progress for
    // a new attempt, and the old failure can still be visible just after retry.
    const stored = String(order.delivery_id)
    const live = await getDelivery(code || stored)
    if (!live || typeof live.status !== 'string' || !live.status) {
      // Permit redelivery of the same event after a transient read failure.
      processedWebhooks.delete(webhookId)
      console.warn('Armada delivery lookup failed', { orderId: order.id })
      return
    }
    verified = verifiedCode(live, stored)
    if (!verified || (code && verified !== code)) return
    if (unresolved && live.status === 'failed') return
    if (unresolved && !DELIVERY_STEPS.includes(live.status) && live.status !== 'canceled') return
    if (!unresolved && live.status !== newDeliveryStatus) return
    newDeliveryStatus = live.status
    source = live
  }
  const step = DELIVERY_STEPS.indexOf(newDeliveryStatus)
  if (step >= 0 && step < currentStep(order)) return
  const newOrderStatus = ORDER_STATUS_FOR_DELIVERY[newDeliveryStatus]

  const logistics = source.logistics as { tracking_url?: string } | undefined
  const link = logistics?.tracking_url || source.trackingLink
  const trackingLink = typeof link === 'string' && link ? link : null
  if (verified) {
    if (!reconcileDelivery(order, verified, newDeliveryStatus, trackingLink)) {
      // A concurrent lookup may have saved an earlier step of this same trip.
      // Only replay forward progress, never a failure or cancellation.
      if (step < 0) return
      const latest = db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id) as Record<string, unknown> | undefined
      if (!latest || latest.delivery_retry_attempt !== order.delivery_retry_attempt ||
          (latest.delivery_id !== verified && latest.delivery_id !== order.delivery_id) ||
          !['confirmed', 'processing', 'shipped'].includes(String(latest.status)) ||
          TERMINAL.includes(String(latest.delivery_status)) || step <= currentStep(latest)) return
      if (!reconcileDelivery(latest, verified, newDeliveryStatus, trackingLink)) return
      order = latest
    }
  } else {
    const stored = !order.delivery_id || order.delivery_id === 'reserving' ? code ?? armadaId ?? order.delivery_id : order.delivery_id
    db.prepare(`UPDATE orders SET delivery_id = ?, delivery_status = ?, status = COALESCE(?, status),
      delivery_tracking_url = COALESCE(?, delivery_tracking_url) WHERE id = ?`)
      .run(stored, newDeliveryStatus, newOrderStatus ?? null, trackingLink, order.id)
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
})

export default router
