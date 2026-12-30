// Pack N Move carries orders abroad. API: https://dev.pnm-ics.com/api/documentation
// The key goes into Authorization without a scheme. The API answers 401 to "Bearer".
const config = () => ({ url: process.env.PNM_API_URL?.replace(/\/+$/, ''), key: process.env.PNM_API_KEY })
export const packNMoveReady = () => { const { url, key } = config(); return !!url && !!key }

type Answer = { status: number; body: Record<string, unknown> }
const object = (value: unknown) => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const https = (value: unknown) => typeof value === 'string' && /^https:\/\//i.test(value) ? value : null

/** Returns null when nothing proves what the carrier did with the request. */
async function call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<Answer | null> {
  const { url, key } = config()
  if (!url || !key) return null
  try {
    const res = await fetch(url + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(20000), body: body ? JSON.stringify(body) : undefined,
      headers: { Authorization: key, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    })
    if (res.status >= 500 || [408, 409, 429].includes(res.status)) {
      console.error(`Pack N Move ${path} returned ${res.status}`)
      return null
    }
    return { status: res.status, body: object(await res.json()) }
  } catch (error) {
    console.error(`Pack N Move ${path} could not be confirmed`, error instanceof Error ? error.message : error)
    return null
  }
}

const accepted = ({ status }: Answer) => status >= 200 && status < 300
const words = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim().slice(0, 500) : null

/** The admin translates the code. The reason is in the carrier's own words. */
export type Refusal = { error: 'SHIPMENT_REFUSED' | 'SHIPMENT_NOT_SENT' | 'SHIPMENT_NOT_CONFIGURED'; reason?: string | null }
const refusal = ({ body }: Answer): Refusal => ({ error: 'SHIPMENT_REFUSED', reason: words(body.message) ?? words(body.error) })

export type Receiver = {
  person_name: string; company_name: string; phone: string; email: string
  line_1: string; line_2?: string; city: string; post_code: string; country_code: string
}
export async function createContact(receiver: Receiver): Promise<number | Refusal> {
  const answer = await call('POST', '/address_books', receiver)
  if (!answer) return { error: 'SHIPMENT_NOT_SENT' }
  const id = object(answer.body.data).id
  return accepted(answer) && typeof id === 'number' ? id : refusal(answer)
}

// The other documented status is "canceled". Orders also keep states of the shop itself in this field, so nothing else may enter it.
const bookedStatuses = ['waiting_validation', 'waiting_pickup', 'picked_up', 'delivered_to_warehouse', 'processing']

export type ShipmentRequest = {
  reference_1: string; shipping_pnm_date: string; items_type: 'parcel'; currency_code: 'KWD'
  customs_value_amount: number; description_of_goods: string; goods_origin_country_code: string
  shipper_id?: number; receiver_id: number
  items: { name: string; qty: number; price: number; weight: number; package_type: string; hs_code: string; length: number; width: number; height: number }[]
}
/** Pack N Move hands parcels to another courier, such as Aramex. If that courier refuses one, there is an error and usually no label. */
export type Shipment = { number: string; status: string; trackingUrl: string | null; labelUrl: string | null; providerError: string | null }

/** On an unclear answer keep the claim: a second request can book a second parcel. */
export async function createShipment(request: ShipmentRequest): Promise<Shipment | Refusal | 'unknown'> {
  const answer = await call('POST', '/shipments', request)
  if (!answer) return 'unknown'
  if (!accepted(answer)) return refusal(answer)
  const data = object(answer.body.data), number = String(data.pnm_number ?? '')
  if (!/^\d{5,30}$/.test(number) || (data.reference_1 && data.reference_1 !== request.reference_1)) return 'unknown'
  // Staff must check a parcel that is cancelled from the start before they send it or book again.
  if (/^cancell?ed$/i.test(String(data.status))) return 'unknown'
  return {
    number, status: bookedStatuses.find(status => status === data.status) ?? 'waiting_pickup',
    trackingUrl: https(data.tracking_url), providerError: words(data.provider_error),
    // Which of these the account receives depends on its settings.
    labelUrl: https(data.label_url) ?? https(data.provider_label_url) ?? https(data.vendor_label_url) ?? https(data.label_url_4x6),
  }
}

/** Orders two times from the carrier. It sends microseconds, which Date drops, so the text decides within one millisecond. */
export const compareTimes = (a: string, b: string) => (Date.parse(a) || 0) - (Date.parse(b) || 0) || (a < b ? -1 : a > b ? 1 : 0)

export type TrackingEvent = { title: string; notes: string; location: string; at: string }
/** The latest event. Null when the carrier did not answer or does not know the number. */
export async function trackShipment(number: string): Promise<TrackingEvent | null> {
  const answer = await call('GET', `/shipments/track?pnm_number=${encodeURIComponent(number)}`)
  if (!answer || !accepted(answer) || !Array.isArray(answer.body.trackingResult)) return null
  const events = answer.body.trackingResult.map(object)
  // The carrier marks the current event but does not document the mark or the order of the list.
  // A cancellation frees the parcel for another booking, so it never wins a tie.
  const cancels = (event: Record<string, unknown>) => Number(/^cancell?ed$/i.test(String(event.title).trim()))
  const event = events.find(event => event.is_current === true)
    ?? events.sort((a, b) => compareTimes(String(a.updated_at), String(b.updated_at)) || cancels(b) - cancels(a)).at(-1)
  if (typeof event?.title !== 'string' || !event.title) return null
  const text = (value: unknown) => typeof value === 'string' ? value.slice(0, 300) : ''
  return { title: text(event.title), notes: text(event.notes), location: text(event.location), at: text(event.updated_at) }
}

/** The carrier reviews each cancellation, so "pending" does not free the parcel or its stock. */
export async function cancelShipment(number: string, why: string): Promise<'approved' | 'pending' | 'rejected' | 'unknown' | Refusal> {
  const answer = await call('POST', '/shipments/cancel', { pnm_number: number, reason: why })
  if (!answer) return 'unknown'
  const status = String((object(answer.body.data).status ?? answer.body.status) || '').toLowerCase()
  if (accepted(answer)) return status === 'approved' || status === 'rejected' ? status : 'pending'
  // An earlier request already waits for review, for example after its answer was lost.
  const refused = refusal(answer)
  return /already has pending cancell?ation/i.test(refused.reason ?? '') ? 'pending' : refused
}
