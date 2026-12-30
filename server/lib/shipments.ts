import { getDb } from '../db/index.js'
import { isDeliveryCode } from './armada.js'
import { logAdminAction } from './audit.js'
import { cancelRequested, type ExportRecord } from './destinations.js'
import { sendShipmentEmail } from './email.js'
import type { ForeignAddress } from './international.js'
import { changeOrder, releaseBooking } from './orderState.js'
import { cancelShipment, createContact, createShipment, trackShipment, type TrackingEvent } from './packNMove.js'

type Order = Record<string, unknown> & { id: number }
const readOrder = (id: number) => getDb().prepare("SELECT * FROM orders WHERE id=? AND country<>'KW'").get(id) as Order | undefined

const packages = { alcohol: 'perfume', oil: 'liquid', solid: 'others' } as const
const net = (order: Order) => Math.round((Number(order.total) - Number(order.shipping_fee)) * 1000) / 1000

/** The carrier accepts one origin per parcel, so this is the origin of most of its value. The invoice lists them all. */
export function mainOrigin(lines: ExportRecord['lines']) {
  const value = new Map<string, number>()
  for (const line of lines) value.set(line.origin, (value.get(line.origin) ?? 0) + line.unitPrice * line.quantity)
  return [...value].sort((a, b) => b[1] - a[1])[0][0]
}

export async function bookShipment(id: number, staffId: number) {
  const db = getDb()
  const claim = db.prepare(`UPDATE orders SET delivery_id='reserving', delivery_status=NULL, delivery_progress=-1, delivery_tracking_url=NULL,
    delivery_label_url=NULL, delivery_event=NULL, customs_status=NULL, booking_staff_id=?, delivery_retry_attempt=delivery_retry_attempt+1,
    booking_reference='ALB-' || id || '-' || (delivery_retry_attempt+1)
    WHERE id=? AND country<>'KW' AND status='confirmed' AND payment_status='paid' AND upi_status IS NOT 'refund_pending'
      AND (delivery_id IS NULL OR delivery_status IN ('failed','canceled')) RETURNING *`).get(staffId, id) as Order | undefined
  if (!claim) return 'busy' as const
  const reference = String(claim.booking_reference)
  const release = (error: string) => {
    db.prepare("UPDATE orders SET delivery_id=NULL WHERE id=? AND booking_reference=? AND delivery_id='reserving'").run(id, reference)
    return { error }
  }

  const address = JSON.parse(String(claim.shipping_address)) as ForeignAddress & { phone: string }
  const { lines } = JSON.parse(String(claim.export_data)) as ExportRecord
  // Customs must see the price the customer paid, so a discount lowers each line. Six decimals keep the sum exact to the fils.
  const paid = net(claim) / lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0)
  const email = db.prepare('SELECT email FROM users WHERE id=?').pluck().get(claim.user_id) as string
  const receiver = await createContact({
    person_name: address.recipient, company_name: address.recipient.length < 3 ? 'Customer' : address.recipient.slice(0, 35),
    phone: address.phone, email, line_1: address.street, line_2: address.region ?? undefined, city: address.city,
    // The UAE and Qatar have no postal codes, but the carrier requires a value.
    post_code: address.postal_code ?? '00000', country_code: address.country,
  })
  if (typeof receiver !== 'number') return release(receiver.error)

  const shipper = Number(process.env.PNM_SHIPPER_ID)
  const shipment = await createShipment({
    reference_1: reference, shipping_pnm_date: new Date(Date.now() + 864e5).toISOString().slice(0, 19), items_type: 'parcel',
    currency_code: 'KWD', customs_value_amount: net(claim),
    description_of_goods: [...new Set(lines.map(line => line.name))].join(', ').slice(0, 100),
    goods_origin_country_code: mainOrigin(lines), shipper_id: shipper || undefined, receiver_id: receiver,
    items: lines.map(line => ({
      name: line.name, qty: line.quantity, price: Math.round(line.unitPrice * paid * 1e6) / 1e6, package_type: packages[line.contents], hs_code: line.hsCode,
      // The carrier ignores quantity when it weighs and measures a line, so each line describes all of its units.
      weight: line.weightG * line.quantity / 1000, length: line.lengthCm, width: line.widthCm, height: line.heightCm * line.quantity,
    })),
  })
  if (shipment === 'unknown') {
    db.prepare("UPDATE orders SET delivery_status='booking_unknown' WHERE id=? AND booking_reference=? AND delivery_id='reserving'").run(id, reference)
    return 'unknown' as const
  }
  if ('error' in shipment) return release(shipment.error)
  if (attach(id, reference, shipment, staffId)) return shipment
  // The carrier answered with a number that another order holds, so staff must look at its portal.
  db.prepare("UPDATE orders SET delivery_status='booking_unknown' WHERE id=? AND booking_reference=? AND delivery_id='reserving'").run(id, reference)
  return 'unknown' as const
}

/** One parcel belongs to one order, checked in the same statement that saves its number. */
function attach(id: number, reference: string, shipment: { number: string; status: string; trackingUrl: string | null; labelUrl: string | null }, staffId: number) {
  const db = getDb()
  return db.transaction(() => {
    const updated = db.prepare(`UPDATE orders SET delivery_id=?, delivery_status=?, delivery_tracking_url=?, delivery_label_url=?
      WHERE id=? AND booking_reference=? AND delivery_id='reserving' AND status='confirmed'
        AND NOT EXISTS (SELECT 1 FROM orders WHERE delivery_id=? AND country<>'KW')`)
      .run(shipment.number, shipment.status, shipment.trackingUrl, shipment.labelUrl, id, reference, shipment.number)
    if (updated.changes) changeOrder(id, { status: 'packed' }, { staffId })
    return !!updated.changes
  })()
}

/** Finishes a booking whose answer was lost. The carrier cannot search by reference, so staff read the number in its portal. */
export async function linkShipment(id: number, number: string, staffId: number) {
  const order = readOrder(id)
  if (order?.delivery_id !== 'reserving' || order.delivery_status !== 'booking_unknown' || !isDeliveryCode(number)) return false
  if (!await trackShipment(number)) return false
  const origin = new URL(process.env.PNM_API_URL!).origin
  const linked = attach(id, String(order.booking_reference), {
    number, status: 'waiting_pickup', trackingUrl: `${origin}/tracking?num=${encodeURIComponent(number)}`, labelUrl: null }, staffId)
  if (linked) logAdminAction(staffId, 'link_shipment', 'order', id, { number, reference: order.booking_reference })
  return linked
}

// The carrier documents these shipment statuses but not its tracking titles. Any other title is shown
// to staff and changes nothing, so staff can record the step themselves.
const onTheWay = ['picked_up', 'delivered_to_warehouse', 'processing', 'in_transit', 'out_for_delivery']
const waiting = ['waiting_validation', 'waiting_pickup']

function applyEvent(order: Order, event: TrackingEvent) {
  const db = getDb()
  const title = event.title.trim().toLowerCase().replace(/[\s-]+/g, '_').replace('cancelled', 'canceled')
  const known = [...onTheWay, ...waiting, 'delivered', 'canceled'].includes(title)
  // A cancellation under review stays visible until the parcel moves or the carrier cancels it.
  const status = !known || (order.delivery_status === cancelRequested && waiting.includes(title)) ? order.delivery_status : title
  return db.transaction(() => {
    const updated = db.prepare(`UPDATE orders SET delivery_event=?, delivery_status=?, delivery_checked_at=datetime('now')
      WHERE id=? AND delivery_id=? AND delivery_retry_attempt=? AND delivery_status IS ? AND status=?`)
      .run(JSON.stringify(event), status, order.id, order.delivery_id, order.delivery_retry_attempt, order.delivery_status, order.status)
    if (!updated.changes) return false
    if (title === 'canceled') releaseBooking(order.id, 'pack_n_move')
    const moved = onTheWay.includes(title) || title === 'delivered'
    if (moved && order.status === 'packed') changeOrder(order.id, { status: 'dispatched' }, 'pack_n_move')
    if (title === 'delivered') changeOrder(order.id, { status: 'delivered' }, 'pack_n_move')
    return moved && order.status === 'packed' ? 'dispatched' : true
  })()
}

/** Asks the carrier about one parcel. Null means that it did not answer. */
export async function refreshShipment(id: number) {
  const order = readOrder(id)
  if (!order || !isDeliveryCode(order.delivery_id) || !['packed', 'dispatched'].includes(String(order.status))) return false
  const event = await trackShipment(order.delivery_id)
  if (!event) {
    // Move on to the other parcels before asking about this one again.
    getDb().prepare("UPDATE orders SET delivery_checked_at=datetime('now') WHERE id=?").run(id)
    return null
  }
  if (applyEvent(order, event) === 'dispatched') notifyShipped(id)
  const now = readOrder(id)!
  return { changed: now.status !== order.status || now.delivery_status !== order.delivery_status, delivery_status: String(now.delivery_status), title: event.title }
}

/** The carrier sends no updates of its own, so ask about the parcels checked longest ago. */
export function startShipmentTracking() {
  // No booking survives a restart, so staff must check one that was in progress.
  getDb().prepare("UPDATE orders SET delivery_status='booking_unknown' WHERE country<>'KW' AND delivery_id='reserving' AND delivery_status IS NULL").run()
  let running = false
  async function check() {
    if (running) return
    running = true
    try {
      const ids = getDb().prepare(`SELECT id FROM orders WHERE country<>'KW' AND status IN ('packed','dispatched')
        AND delivery_id IS NOT NULL AND delivery_id<>'reserving' ORDER BY delivery_checked_at LIMIT 40`).pluck().all() as number[]
      for (const id of ids) await refreshShipment(id)
    } catch (error) {
      console.error('Shipment tracking failed', error)
    } finally { running = false }
  }
  setInterval(() => void check(), 30 * 60_000).unref()
}

export function notifyShipped(id: number) {
  const order = getDb().prepare(`SELECT o.id, o.delivery_tracking_url AS url, coalesce(o.guest_locale, u.locale) AS locale, u.email
    FROM orders o JOIN users u ON u.id=o.user_id WHERE o.id=? AND o.country<>'KW'`).get(id) as
    { id: number; url: string | null; locale: string | null; email: string } | undefined
  if (order?.url) void sendShipmentEmail(order.email, { id, url: order.url, locale: order.locale === 'ar' ? 'ar' : 'en' })
}

/** Asks the carrier to cancel. Returns null once the carrier has approved it, and why the order must wait otherwise. */
export async function requestCancellation(order: Record<string, unknown>, staffId: number) {
  if (order.delivery_status === cancelRequested) return { status: 409, error: 'SHIPMENT_CANCEL_PENDING' }
  // Claim the request first, so two staff members never ask the carrier twice.
  const move = (from: unknown, to: unknown) => getDb().prepare(`UPDATE orders SET delivery_status=?
    WHERE id=? AND delivery_id=? AND delivery_retry_attempt=? AND delivery_status IS ? AND status='packed'`)
    .run(to, order.id, order.delivery_id, order.delivery_retry_attempt, from).changes
  if (!move(order.delivery_status, cancelRequested)) return { status: 409, error: 'STALE_ORDER' }
  const answer = await cancelShipment(String(order.delivery_id), 'Cancelled by the store')
  if (answer === 'approved') return null
  if (answer !== 'pending') {
    move(cancelRequested, order.delivery_status)
    return { status: 502, error: answer.error }
  }
  logAdminAction(staffId, 'request_shipment_cancellation', 'order', Number(order.id), { number: order.delivery_id })
  return { status: 409, error: 'SHIPMENT_CANCEL_PENDING' }
}

/** Staff record the carrier's decision, because the API has no way to read it. */
export function settleCancellation(id: number, number: string, approved: boolean, note: string, staffId: number) {
  const db = getDb()
  return db.transaction(() => {
    const updated = db.prepare(`UPDATE orders SET delivery_status=? WHERE id=? AND country<>'KW' AND status='packed' AND delivery_id=? AND delivery_status=?`)
      .run(approved ? 'canceled' : 'waiting_pickup', id, number, cancelRequested)
    if (!updated.changes) return false
    if (approved) releaseBooking(id, 'pack_n_move')
    logAdminAction(staffId, 'settle_shipment_cancellation', 'order', id, { number, approved, note })
    return true
  })()
}
