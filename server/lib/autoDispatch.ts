import { getDb } from '../db/index.js'
import { createDelivery, getBranches } from './armada.js'
import type { ArmadaDelivery, BranchKey, CreateDeliveryParams } from './armada.js'

// Legacy orders have no snapshot. Never mix a snapshot with later address edits.
export function deliveryAddress(order: Record<string, unknown>): (CreateDeliveryParams['address'] & { phone?: string }) | null {
  try {
    const address = (order.shipping_address ? JSON.parse(String(order.shipping_address)) : order) as CreateDeliveryParams['address'] & { phone?: string }
    return address?.street && address.area ? address : null
  } catch {
    return null
  }
}

export const DISPATCH_FAILED_BLOCK = '⚠️ تعذر إرسال الطلب إلى أرمادا تلقائياً، يرجى الإرسال يدوياً من لوحة التحكم'

// Both automatic and staff bookings acquire the same claim before contacting Armada.
export async function bookDelivery(params: CreateDeliveryParams): Promise<ArmadaDelivery | 'busy' | 'unknown' | null> {
  const db = getDb()
  const { orderId, branchKey } = params
  const claimed = db.prepare(
    "UPDATE orders SET delivery_id = 'reserving' WHERE id = ? AND status = 'confirmed' AND upi_status = 'paid' AND delivery_id IS NULL"
  ).run(orderId)
  if (!claimed.changes) return 'busy'
  const delivery = await createDelivery(params)
  if (delivery === 'unknown') {
    db.prepare("UPDATE orders SET delivery_status = 'booking_unknown' WHERE id = ? AND delivery_id = 'reserving'").run(orderId)
    return 'unknown'
  }
  if (!delivery) {
    db.prepare("UPDATE orders SET delivery_id = NULL WHERE id = ? AND delivery_id = 'reserving'").run(orderId)
    return null
  }
  const branch = getBranches().find(b => b.key === branchKey)
  // The initial webhook can arrive before the create response.
  db.prepare(`UPDATE orders SET delivery_id = ?,
    delivery_status = CASE WHEN delivery_id = 'reserving' THEN ? ELSE delivery_status END,
    delivery_tracking_url = COALESCE(delivery_tracking_url, ?), delivery_branch = ?, delivery_fee = ?
    WHERE id = ? AND delivery_id IN ('reserving', ?)`)
    .run(delivery.code, delivery.status, delivery.trackingLink, branch?.name || branchKey, delivery.deliveryFee, orderId, delivery.code)
  return delivery
}

export async function autoDispatchToArmada(orderId: number): Promise<string | null> {
  const db = getDb()
  const order = db.prepare(
    `SELECT o.*, u.name_en, u.phone, a.street, a.city, a.area, a.block, a.building, a.floor, a.apartment, a.latitude, a.longitude
     FROM orders o JOIN users u ON u.id = o.user_id
     LEFT JOIN addresses a ON a.id = o.address_id
     WHERE o.id = ?`
  ).get(orderId) as Record<string, unknown> | undefined

  if (!order || order.status !== 'confirmed' || order.upi_status !== 'paid' || order.delivery_id) return null
  const address = deliveryAddress(order)
  if (!address) return DISPATCH_FAILED_BLOCK
  if (!address.phone && !order.phone) {
    console.warn(`Auto-dispatch: Order ${orderId} has no phone — skipping`)
    return DISPATCH_FAILED_BLOCK
  }

  const defaultBranchKey = (process.env.ARMADA_DEFAULT_BRANCH || 'qurain') as BranchKey
  const customerName = (order.name_en as string) || 'Customer'
  const customerPhone = address.phone || String(order.phone)
  const total = Number(order.total)

  const delivery = await bookDelivery({
    orderId,
    branchKey: defaultBranchKey,
    customerName,
    customerPhone,
    amount: total,
    scheduledDate: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    address,
  })

  if (delivery === 'busy') return null
  if (delivery === 'unknown') return `تحقق من الحجز ALB-${orderId} مع أرمادا قبل طلب سائق آخر`
  if (!delivery) return DISPATCH_FAILED_BLOCK

  const branch = getBranches().find((b) => b.key === defaultBranchKey)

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
