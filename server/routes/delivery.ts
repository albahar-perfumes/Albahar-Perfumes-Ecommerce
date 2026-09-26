import { Router } from 'express'
import { getDb } from '../db/index.js'
import { requireAdmin } from '../middleware/auth.js'
import { createDelivery, cancelDelivery, retryDelivery, getBranches, getDelivery, estimateFee } from '../lib/armada.js'
import type { BranchKey } from '../lib/armada.js'
import { sendWhatsAppNotification } from '../lib/whatsapp.js'
import { getAreaNames, getAreaData } from '../lib/kuwaitAddressData.js'

const router = Router()

const processedWebhooks = new Set<string>()

// Order status each Armada delivery status moves the order to (webhook).
const ORDER_STATUS_FOR_DELIVERY: Partial<Record<string, string>> = {
  accepted: 'processing',
  en_route: 'shipped',
  completed: 'delivered',
  failed: 'confirmed',
  canceled: 'confirmed',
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
    "SELECT o.*, u.name_en, u.phone, a.street, a.city, a.area, a.block, a.building FROM orders o JOIN users u ON u.id = o.user_id LEFT JOIN addresses a ON a.id = o.address_id WHERE o.id = ?"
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
    res.status(400).json({ ok: false, error: 'Delivery already dispatched' })
    return
  }

  if (!order.phone) {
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
  const customerPhone = String(order.phone)
  const total = Number(order.total)

  const delivery = await createDelivery({
    orderId: order_id,
    branchKey: resolvedBranch as BranchKey,
    customerName,
    customerPhone,
    amount: total,
    address: {
      area: order.area as string | undefined,
      block: order.block as string | undefined,
      street: order.street as string,
      building: order.building as string | undefined,
    },
  })

  if (!delivery) {
    res.status(502).json({ ok: false, error: 'Failed to create delivery with Armada' })
    return
  }

  const branch = getBranches().find((b) => b.key === resolvedBranch)

  db.prepare(
    'UPDATE orders SET delivery_id = ?, delivery_status = ?, delivery_tracking_url = ?, delivery_branch = ?, delivery_fee = ? WHERE id = ?'
  ).run(delivery.id, delivery.status, delivery.trackingLink, branch?.name || resolvedBranch, delivery.deliveryFee, order_id)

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
  const order = db.prepare('SELECT delivery_id, delivery_status FROM orders WHERE id = ?').get(order_id) as Record<string, unknown> | undefined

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
  if (deliveryStatus !== 'pending' && deliveryStatus !== 'accepted') {
    res.status(400).json({ ok: false, error: 'Delivery can only be cancelled while pending or accepted' })
    return
  }

  let effectiveId = deliveryId
  if (!/^[0-9a-f]{24}$/i.test(deliveryId)) {
    const resolved = await getDelivery(deliveryId)
    if (resolved?.id) {
      effectiveId = resolved.id as string
      db.prepare('UPDATE orders SET delivery_id = ? WHERE id = ?').run(effectiveId, order_id)
    }
  }

  const live = await getDelivery(effectiveId)
  if (live) {
    const actualStatus = live.status as string
    if (actualStatus === 'completed' || actualStatus === 'canceled' || actualStatus === 'failed') {
      db.prepare('UPDATE orders SET delivery_status = ? WHERE id = ?').run(actualStatus, order_id)
      res.status(400).json({ ok: false, error: `Cannot cancel — delivery is already ${actualStatus}` })
      return
    }
  }

  const cancelled = await cancelDelivery(effectiveId, reason || 'Cancelled by admin')
  if (!cancelled.ok) {
    res.status(502).json({ ok: false, error: cancelled.error || 'Failed to cancel delivery with Armada' })
    return
  }

  db.prepare("UPDATE orders SET delivery_status = 'canceled' WHERE id = ?").run(order_id)
  res.json({ ok: true, data: null })
})

router.post('/delivery/retry', requireAdmin, async (req, res) => {
  const { order_id } = req.body as { order_id?: number }

  if (!order_id || typeof order_id !== 'number') {
    res.status(400).json({ ok: false, error: 'order_id required' })
    return
  }

  const db = getDb()
  const order = db.prepare('SELECT delivery_id, delivery_status FROM orders WHERE id = ?').get(order_id) as Record<string, unknown> | undefined

  if (!order) {
    res.status(404).json({ ok: false, error: 'Order not found' })
    return
  }

  const deliveryId = order.delivery_id as string | undefined
  if (!deliveryId) {
    res.status(400).json({ ok: false, error: 'No delivery dispatched for this order' })
    return
  }

  let effectiveId = deliveryId
  if (!/^[0-9a-f]{24}$/i.test(deliveryId)) {
    const resolved = await getDelivery(deliveryId)
    if (resolved?.id) {
      effectiveId = resolved.id as string
      db.prepare('UPDATE orders SET delivery_id = ? WHERE id = ?').run(effectiveId, order_id)
    }
  }

  const live = await getDelivery(effectiveId)
  if (live) {
    const actualStatus = live.status as string
    if (actualStatus !== 'failed') {
      db.prepare('UPDATE orders SET delivery_status = ? WHERE id = ?').run(actualStatus, order_id)
      res.status(409).json({ ok: false, error: `Cannot retry — delivery status is ${actualStatus}` })
      return
    }
  } else {
    res.status(409).json({ ok: false, error: 'Can only retry failed deliveries' })
    return
  }

  const retried = await retryDelivery(effectiveId)
  if (!retried.ok) {
    res.status(502).json({ ok: false, error: retried.error || 'Failed to retry delivery with Armada' })
    return
  }

  db.prepare("UPDATE orders SET delivery_status = 'pending', status = 'confirmed' WHERE id = ?").run(order_id)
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

  const fallbackFee = process.env.DELIVERY_FEE != null ? Number(process.env.DELIVERY_FEE) : 3

  res.json({
    ok: true,
    data: {
      fee: fee ?? fallbackFee,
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

router.post('/delivery/webhook', (req, res) => {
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
    const threshold = Number(body.warningBalanceLevel)
    if (!Number.isNaN(balance) && !Number.isNaN(threshold)) {
      void sendWhatsAppNotification(
        `⚠️ رصيد حساب أرمادا منخفض: ${balance.toFixed(3)} KWD (الحد الأدنى ${threshold.toFixed(3)} KWD)`
      )
    }
    return
  }

  // Armada's payload `id` is its internal id; `code` is what createDelivery
  // stores as delivery_id (cancel/retry may later swap in the internal id), so
  // match either, then fall back to our ALB-<orderId> reference.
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
    if (order && (code || armadaId)) {
      db.prepare('UPDATE orders SET delivery_id = ? WHERE id = ?').run(code ?? armadaId, order.id)
    }
  }

  if (!order) {
    console.warn(`${logPrefix} → no matching order (content-type=${req.headers['content-type'] ?? '-'})`)
    return
  }
  console.warn(`${logPrefix} → order ${order.id}`)

  // Armada sends both `delivery.<status>` topics (per docs) and `order.updated`
  // (seen from the dashboard test), so the payload status wins and the topic
  // suffix is only a fallback.
  const newDeliveryStatus = typeof body.status === 'string' && body.status
    ? body.status
    : topic?.startsWith('delivery.') ? topic.slice('delivery.'.length) : undefined
  if (!newDeliveryStatus) return
  const newOrderStatus = ORDER_STATUS_FOR_DELIVERY[newDeliveryStatus]

  const trackingLink = typeof body.trackingLink === 'string' && body.trackingLink ? body.trackingLink : null
  db.prepare('UPDATE orders SET delivery_status = ?, delivery_tracking_url = COALESCE(?, delivery_tracking_url) WHERE id = ?')
    .run(newDeliveryStatus, trackingLink, order.id)

  if (newOrderStatus) {
    db.prepare('UPDATE orders SET status = ? WHERE id = ? AND status != ?')
      .run(newOrderStatus, order.id, 'cancelled')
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
