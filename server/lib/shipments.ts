import { getDb } from '../db/index.js'
import { isDeliveryCode } from './armada.js'
import { logAdminAction } from './audit.js'
import { cancelReported, cancelRequested, cancelSending, cancelUnknown, isCancelling, type ExportRecord } from './destinations.js'
import { sendShipmentEmail } from './email.js'
import type { ForeignAddress } from './international.js'
import { changeOrder, releaseBooking } from './orderState.js'
import { cancelShipment, compareTimes, createContact, createShipment, packNMoveReady, trackShipment, type Refusal, type Shipment, type TrackingEvent } from './packNMove.js'

type Order = Record<string, unknown> & { id: number }
const readOrder = (id: number) => getDb().prepare("SELECT * FROM orders WHERE id=? AND country<>'KW'").get(id) as Order | undefined

const packages = { alcohol: 'perfume', oil: 'liquid', solid: 'others' } as const

/** The carrier accepts one origin per parcel, so this is the origin of most of its value. The invoice lists them all. */
export function mainOrigin(lines: ExportRecord['lines']) {
  const value = new Map<string, number>()
  for (const line of lines) value.set(line.origin, (value.get(line.origin) ?? 0) + line.paidFils)
  return [...value].sort((a, b) => b[1] - a[1])[0][0]
}

/** The carrier takes a price per unit. A line that does not divide evenly becomes two groups one fils apart, so customs see the exact total. */
function unitPrices({ paidFils, quantity }: ExportRecord['lines'][number]) {
  const fils = Math.floor(paidFils / quantity), extra = paidFils % quantity
  return [{ qty: quantity - extra, fils }, { qty: extra, fils: fils + 1 }].filter(({ qty }) => qty)
}

export async function bookShipment(id: number, staffId: number) {
  const notReady: Refusal = { error: 'SHIPMENT_NOT_CONFIGURED' }
  if (!packNMoveReady()) return notReady
  const db = getDb()
  const claim = db.prepare(`UPDATE orders SET delivery_id='reserving', delivery_status=NULL, delivery_progress=-1, delivery_tracking_url=NULL,
    delivery_label_url=NULL, delivery_error=NULL, delivery_event=NULL, customs_status=NULL, booking_staff_id=?, delivery_retry_attempt=delivery_retry_attempt+1,
    booking_reference='ALB-' || id || '-' || (delivery_retry_attempt+1)
    WHERE id=? AND country<>'KW' AND status='confirmed' AND payment_status='paid' AND upi_status IS NOT 'refund_pending'
      AND (delivery_id IS NULL OR delivery_status IN ('failed','canceled')) RETURNING *`).get(staffId, id) as Order | undefined
  if (!claim) return 'busy' as const
  const reference = String(claim.booking_reference)
  const release = (refusal: Refusal) => {
    db.prepare("UPDATE orders SET delivery_id=NULL WHERE id=? AND booking_reference=? AND delivery_id='reserving'").run(id, reference)
    return refusal
  }

  const address = JSON.parse(String(claim.shipping_address)) as ForeignAddress & { phone: string }
  const { lines } = JSON.parse(String(claim.export_data)) as ExportRecord
  const email = db.prepare('SELECT email FROM users WHERE id=?').pluck().get(claim.user_id) as string
  const receiver = await createContact({
    person_name: address.recipient, company_name: address.recipient.length < 3 ? 'Customer' : address.recipient.slice(0, 35),
    phone: address.phone, email, line_1: address.street, line_2: address.region ?? undefined, city: address.city,
    // The UAE and Qatar have no postal codes, but the carrier requires a value.
    post_code: address.postal_code ?? '00000', country_code: address.country,
  })
  if (typeof receiver !== 'number') return release(receiver)

  const shipper = Number(process.env.PNM_SHIPPER_ID)
  const shipment = await createShipment({
    reference_1: reference, shipping_pnm_date: new Date(Date.now() + 864e5).toISOString().slice(0, 19), items_type: 'parcel',
    currency_code: 'KWD', customs_value_amount: lines.reduce((sum, line) => sum + line.paidFils, 0) / 1000,
    description_of_goods: [...new Set(lines.map(line => line.name))].join(', ').slice(0, 100),
    goods_origin_country_code: mainOrigin(lines), shipper_id: shipper || undefined, receiver_id: receiver,
    items: lines.flatMap(line => unitPrices(line).map(({ qty, fils }) => ({
      name: line.name, qty, price: fils / 1000, package_type: packages[line.contents], hs_code: line.hsCode,
      // The carrier ignores quantity when it weighs and measures a line, so each line describes all of its units.
      weight: line.weightG * qty / 1000, length: line.lengthCm, width: line.widthCm, height: line.heightCm * qty,
    }))),
  })
  if (shipment !== 'unknown') {
    if ('error' in shipment) return release(shipment)
    if (attach(id, reference, shipment, staffId)) return shipment
  }
  // The answer was lost, or it has a number that another order holds. Staff must look at the carrier's portal.
  db.prepare("UPDATE orders SET delivery_status='booking_unknown' WHERE id=? AND booking_reference=? AND delivery_id='reserving'").run(id, reference)
  return 'unknown' as const
}

/** One parcel belongs to one order, checked in the same statement that saves its number. */
function attach(id: number, reference: string, shipment: Shipment, staffId: number) {
  const db = getDb()
  return db.transaction(() => {
    const updated = db.prepare(`UPDATE orders SET delivery_id=?, delivery_status=?, delivery_tracking_url=?, delivery_label_url=?, delivery_error=?
      WHERE id=? AND booking_reference=? AND delivery_id='reserving' AND status='confirmed'
        AND NOT EXISTS (SELECT 1 FROM orders WHERE delivery_id=? AND country<>'KW')`)
      .run(shipment.number, shipment.status, shipment.trackingUrl, shipment.labelUrl, shipment.providerError, id, reference, shipment.number)
    if (updated.changes) changeOrder(id, { status: 'packed' }, { staffId })
    return !!updated.changes
  })()
}

/** Finishes the booking with this reference, whose answer was lost. The carrier cannot search by reference, so staff read the number in its portal. */
export async function linkShipment(id: number, reference: string, number: string, staffId: number) {
  const order = readOrder(id)
  if (order?.delivery_id !== 'reserving' || order.delivery_status !== 'booking_unknown' || order.booking_reference !== reference || !isDeliveryCode(number)) return false
  const tracking = await trackShipment(number)
  if (!tracking) return false
  const origin = new URL(process.env.PNM_API_URL!).origin
  const linked = attach(id, reference, {
    number, status: 'waiting_pickup', trackingUrl: `${origin}/tracking?num=${encodeURIComponent(number)}`, labelUrl: null, providerError: null }, staffId)
  if (!linked) return false
  logAdminAction(staffId, 'link_shipment', 'order', id, { number, reference })
  // The parcel can be on its way already.
  if (applyTracking(readOrder(id)!, tracking) === 'dispatched') notifyShipped(id)
  return true
}

// The carrier documents these shipment statuses but not its tracking titles. Any other title is shown
// to staff and changes nothing, so staff can record the step themselves.
const steps = ['waiting_validation', 'waiting_pickup', 'picked_up', 'delivered_to_warehouse', 'processing', 'in_transit', 'out_for_delivery', 'delivered']
const pickedUp = steps.indexOf('picked_up')

const statusOf = (title: string) => title.trim().toLowerCase().replace(/[\s-]+/g, '_').replace('cancelled', 'canceled')

/** The event that the order shows, and the times of the cancellations that staff were already asked to check. */
type SavedEvent = TrackingEvent & { cancellations?: string[] }

function applyTracking(asked: Order, { event, events }: NonNullable<Awaited<ReturnType<typeof trackShipment>>>) {
  const db = getDb()
  return db.transaction(() => {
    // Another answer can arrive while this one is on its way, so continue from the order as it is now.
    // An answer from before a new booking or a new cancellation request says nothing about either.
    const order = readOrder(asked.id)
    if (!order || !['packed', 'dispatched'].includes(String(order.status)) || order.delivery_id !== asked.delivery_id
      || order.delivery_retry_attempt !== asked.delivery_retry_attempt || order.cancel_request !== asked.cancel_request) return false
    // Several events can arrive between two checks. The furthest step counts, so a late event never takes a parcel back
    // and a cancellation never hides that the courier has the parcel.
    const step = Math.max(...[String(order.delivery_status), ...events.map(e => statusOf(e.title))].map(status => steps.indexOf(status)))
    const latest = order.delivery_event ? JSON.parse(String(order.delivery_event)) as SavedEvent : null
    const age = compareTimes(event.at, latest?.at ?? '')
    const isNew = !latest || age > 0 || (age === 0 && event.title !== latest.title)
    // Tracking never frees a parcel for a new booking. It only asks staff to check, once for each cancellation. The carrier does
    // not document its times or their order, so neither can excuse a cancellation. After dispatch, staff record the failure.
    const checked = latest?.cancellations ?? []
    const cancelled = events.filter(e => statusOf(e.title) === 'canceled' && !checked.includes(e.at)).map(e => e.at)
    // During a cancellation, staff record the carrier's decision before anything changes.
    const open = isCancelling(order.delivery_status)
    const reported = !open && order.status === 'packed' && step < pickedUp && cancelled.length > 0
    const status = reported ? cancelReported : open || step < 0 ? order.delivery_status : steps[step]
    const saved: SavedEvent = { ...(latest && !isNew ? latest : event), cancellations: reported ? [...checked, ...cancelled] : checked }
    db.prepare(`UPDATE orders SET delivery_event=?, delivery_status=?, cancel_request=cancel_request+?, delivery_checked_at=datetime('now') WHERE id=?`)
      .run(JSON.stringify(saved), status, reported ? 1 : 0, order.id)
    if (open || reported) return true
    const moved = step >= pickedUp && order.status === 'packed'
    if (moved) changeOrder(order.id, { status: 'dispatched' }, 'pack_n_move')
    if (status === 'delivered') changeOrder(order.id, { status: 'delivered' }, 'pack_n_move')
    return moved ? 'dispatched' : true
  })()
}

/** Asks the carrier about one parcel. Null means that it did not answer. */
export async function refreshShipment(id: number) {
  const order = readOrder(id)
  if (!order || !isDeliveryCode(order.delivery_id) || !['packed', 'dispatched'].includes(String(order.status))) return false
  const tracking = await trackShipment(order.delivery_id)
  if (!tracking) {
    // Move on to the other parcels before asking about this one again.
    getDb().prepare("UPDATE orders SET delivery_checked_at=datetime('now') WHERE id=?").run(id)
    return null
  }
  if (applyTracking(order, tracking) === 'dispatched') notifyShipped(id)
  const now = readOrder(id)!
  const shown = now.delivery_event ? JSON.parse(String(now.delivery_event)) as TrackingEvent : tracking.event
  return { changed: now.status !== order.status || now.delivery_status !== order.delivery_status, delivery_status: String(now.delivery_status), title: shown.title }
}

/** The carrier sends no updates of its own, so ask about the parcels checked longest ago. */
export function startShipmentTracking() {
  // No booking survives a restart, so staff must check one that was in progress.
  getDb().prepare("UPDATE orders SET delivery_status='booking_unknown' WHERE country<>'KW' AND delivery_id='reserving' AND delivery_status IS NULL").run()
  // The carrier may have received a cancellation whose answer was lost.
  getDb().prepare('UPDATE orders SET delivery_status=? WHERE delivery_status=?').run(cancelUnknown, cancelSending)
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
  const again = order.delivery_status === cancelUnknown
  if (isCancelling(order.delivery_status) && !again) return { status: 409, error: 'SHIPMENT_CANCEL_PENDING' }
  if (!packNMoveReady()) return { status: 502, error: 'SHIPMENT_NOT_CONFIGURED' }
  // Claim the request first, so two staff members never ask the carrier twice.
  const move = (from: unknown, to: unknown) => getDb().prepare(`UPDATE orders SET delivery_status=?, cancel_request=cancel_request+${to === cancelSending ? 1 : 0}
    WHERE id=? AND delivery_id=? AND delivery_retry_attempt=? AND delivery_status IS ? AND status='packed'`)
    .run(to, order.id, order.delivery_id, order.delivery_retry_attempt, from).changes
  if (!move(order.delivery_status, cancelSending)) return { status: 409, error: 'STALE_ORDER' }
  const answer = await cancelShipment(String(order.delivery_id), 'Cancelled by the store')
  if (answer === 'approved') return null
  if (typeof answer === 'object') {
    // A refusal does not say what happened to an earlier request without an answer, so that one stays open.
    move(cancelSending, order.delivery_status)
    return { status: 502, ...answer }
  }
  if (answer === 'rejected') {
    move(cancelSending, again ? 'waiting_pickup' : order.delivery_status)
    return { status: 502, error: 'SHIPMENT_CANCEL_REJECTED' }
  }
  move(cancelSending, answer === 'pending' ? cancelRequested : cancelUnknown)
  logAdminAction(staffId, 'request_shipment_cancellation', 'order', Number(order.id), { number: order.delivery_id, answer })
  return answer === 'pending' ? { status: 409, error: 'SHIPMENT_CANCEL_PENDING' } : { status: 502, error: 'SHIPMENT_CANCEL_UNKNOWN' }
}

/** Staff record the carrier's decision on one request, because the API has no way to read it. */
export function settleCancellation(id: number, number: string, request: number, approved: boolean, note: string, staffId: number) {
  const db = getDb()
  return db.transaction(() => {
    const updated = db.prepare(`UPDATE orders SET delivery_status=? WHERE id=? AND country<>'KW' AND status='packed' AND delivery_id=? AND delivery_status IN (?,?,?) AND cancel_request=?`)
      .run(approved ? 'canceled' : 'waiting_pickup', id, number, cancelRequested, cancelUnknown, cancelReported, request)
    if (!updated.changes) return false
    if (approved) releaseBooking(id, 'pack_n_move')
    logAdminAction(staffId, 'settle_shipment_cancellation', 'order', id, { number, approved, note })
    return true
  })()
}
