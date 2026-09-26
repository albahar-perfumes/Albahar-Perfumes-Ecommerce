import { getDb } from '../db/index.js'
import { createDelivery, getBranches } from './armada.js'
import type { BranchKey } from './armada.js'

export const DISPATCH_FAILED_BLOCK = '⚠️ تعذر إرسال الطلب إلى أرمادا تلقائياً، يرجى الإرسال يدوياً من لوحة التحكم'

// Attempts to dispatch a paid order to Armada. Returns the block to append to
// the merchant's WhatsApp message: tracking details on success, a failure
// warning when dispatch failed, or null when the order wasn't eligible or was
// already claimed. On failure the 'reserving' claim is released so the admin
// Dispatch button reappears for a manual retry.
export async function autoDispatchToArmada(orderId: number): Promise<string | null> {
  const db = getDb()
  const claimed = db.prepare(
    "UPDATE orders SET delivery_id = 'reserving' WHERE id = ? AND status = 'confirmed' AND upi_status = 'paid' AND delivery_id IS NULL"
  ).run(orderId)
  if (claimed.changes === 0) return null

  try {
    const trackingBlock = await dispatchClaimedOrder(orderId)
    if (trackingBlock) return trackingBlock
  } catch (err) {
    console.error(`Auto-dispatch failed for order ${orderId}:`, err)
  }

  db.prepare("UPDATE orders SET delivery_id = NULL WHERE id = ? AND delivery_id = 'reserving'").run(orderId)
  return DISPATCH_FAILED_BLOCK
}

// Creates the Armada delivery for an order already claimed as 'reserving' and
// records it on the order. Returns the tracking block, or null on failure.
async function dispatchClaimedOrder(orderId: number): Promise<string | null> {
  const db = getDb()
  const order = db.prepare(
    `SELECT o.*, u.name_en, u.phone, a.street, a.city, a.area, a.block, a.building
     FROM orders o JOIN users u ON u.id = o.user_id
     LEFT JOIN addresses a ON a.id = o.address_id
     WHERE o.id = ?`
  ).get(orderId) as Record<string, unknown> | undefined

  if (!order) return null
  if (!order.phone) {
    console.warn(`Auto-dispatch: Order ${orderId} has no phone — skipping`)
    return null
  }

  const defaultBranchKey = (process.env.ARMADA_DEFAULT_BRANCH || 'qurain') as BranchKey
  const customerName = (order.name_en as string) || 'Customer'
  const customerPhone = String(order.phone)
  const total = Number(order.total)

  const delivery = await createDelivery({
    orderId,
    branchKey: defaultBranchKey,
    customerName,
    customerPhone,
    amount: total,
    scheduledDate: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    address: {
      area: order.area as string | undefined,
      block: order.block as string | undefined,
      street: order.street as string,
      building: order.building as string | undefined,
    },
  })

  if (!delivery) {
    console.warn(`Auto-dispatch: Failed to create Armada delivery for order ${orderId}`)
    return null
  }

  const branch = getBranches().find((b) => b.key === defaultBranchKey)

  db.prepare(
    'UPDATE orders SET delivery_id = ?, delivery_status = ?, delivery_tracking_url = ?, delivery_branch = ?, delivery_fee = ? WHERE id = ?'
  ).run(delivery.id, delivery.status, delivery.trackingLink, branch?.name || defaultBranchKey, delivery.deliveryFee, orderId)

  const chargedFee = Number(order.shipping_fee ?? 0)
  const realFee = Number(delivery.deliveryFee ?? 0)
  if (realFee - chargedFee > 0.1) {
    console.warn(
      `⚠️  Delivery fee shortfall on order ${orderId}: charged ${chargedFee.toFixed(3)} KWD, ` +
      `actual Armada fee ${realFee.toFixed(3)} KWD (shortfall ${(realFee - chargedFee).toFixed(3)} KWD).`
    )
  }

  console.warn(`Auto-dispatch: Order ${orderId} dispatched to Armada (${delivery.id})`)

  return `🚚 تم إرسال الطلب للتوصيل من فرع ${branch?.name || defaultBranchKey}\n` +
    `كود التوصيل: ${delivery.code}\n` +
    `رابط التتبع: ${delivery.trackingLink}`
}
