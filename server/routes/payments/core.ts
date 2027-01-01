import { createHmac, timingSafeEqual } from 'node:crypto'
import { getDb } from '../../db/index.js'
import { rejectGatewayRequest, reserveGatewayRefund } from '../../lib/refunds.js'

export const UPAY_API_BASE = process.env.UPAY_API_BASE || (
  process.env.UPAYMENTS_ENVIRONMENT === 'production'
    ? 'https://uapi.upayments.com'
    : 'https://sandboxapi.upayments.com'
)

export const UPAY_API_KEY = process.env.UPAYMENTS_API_KEY || ''
// "API Secret Key" from the uPayments dashboard (Merchant API Details), used to HMAC-sign requests.
export const UPAY_API_SECRET = process.env.UPAYMENTS_SECRET || ''
export const SERVER_URL = process.env.SERVER_URL || 'http://localhost:3001'
export const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || 'http://localhost:5173'

export function signOrderId(orderId: number): string {
  return createHmac('sha256', process.env.TOKEN_SECRET || '')
    .update(String(orderId))
    .digest('hex')
}

export function validateOrderSig(orderId: number, sig: string): boolean {
  if (!sig) return false
  const expected = signOrderId(orderId)
  if (sig.length !== expected.length) return false
  try {
    return timingSafeEqual(Buffer.from(sig), Buffer.from(expected))
  } catch {
    return false
  }
}

/**
 * Builds uPayments auth headers. With a secret configured, every request is HMAC-signed:
 * X-Signature = base64(HMAC_SHA256(timestamp + METHOD + path + body, secret)), where `path` is
 * everything after /api/v1/ and `body` is the exact string sent (empty for GET).
 * Signatures expire 1 minute after X-Timestamp, so build headers per attempt.
 * Required by uPayments from 2027-01-01. https://developers.upayments.com/reference/hmac-authentication
 */
export function upayHeaders(method: 'GET' | 'POST', path: string, body = '', secret = UPAY_API_SECRET): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json', Authorization: `Bearer ${UPAY_API_KEY}` }
  if (body) headers['Content-Type'] = 'application/json'
  if (secret) {
    const timestamp = String(Math.floor(Date.now() / 1000))
    headers['X-Timestamp'] = timestamp
    headers['X-Signature'] = createHmac('sha256', secret).update(timestamp + method + path + body).digest('base64')
  }
  return headers
}

/** POST/GET to `${UPAY_API_BASE}/api/v1/${path}` with signed headers. */
function upayFetch(method: 'GET' | 'POST', path: string, body: string | undefined, timeoutMs: number): Promise<Response> {
  return fetch(`${UPAY_API_BASE}/api/v1/${path}`, {
    method,
    headers: upayHeaders(method, path, body),
    body,
    signal: AbortSignal.timeout(timeoutMs),
  })
}

// fetch gives up on a connection that never opens after 10 s, before our own limit, with a different error.
function timedOut(e: unknown) {
  return e instanceof Error && (e.name === 'TimeoutError' || (e.cause instanceof Error && e.cause.name === 'ConnectTimeoutError'))
}

/** Tries again after a quick error. After a timeout the shopper has waited long enough, and nobody received a link to pay. */
export async function upayCharge(body: Record<string, unknown>): Promise<{ url: string; session_id: string } | null> {
  const maxRetries = 3
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const res = await upayFetch('POST', 'charge', JSON.stringify(body), 15000)
      if (!res.ok) {
        const text = await res.text()
        console.error(`uPayments charge error (attempt ${attempt}/${maxRetries}):`, res.status, text)
        if (attempt < maxRetries) { await new Promise((r) => setTimeout(r, 1000 * attempt)); continue }
        return null
      }
      const json = (await res.json()) as { status: boolean; data?: { link: string; session_id?: string } }
      if (!json.status || !json.data?.link) {
        if (attempt < maxRetries) { await new Promise((r) => setTimeout(r, 1000 * attempt)); continue }
        return null
      }
      const sessionId = json.data.session_id || (() => { try { return new URL(json.data.link!).searchParams.get('session_id') || '' } catch { return '' } })()
      return { url: json.data.link, session_id: sessionId }
    } catch (e) {
      console.error(`uPayments charge exception (attempt ${attempt}/${maxRetries}):`, e)
      if (attempt < maxRetries && !timedOut(e)) { await new Promise((r) => setTimeout(r, 1000 * attempt)); continue }
      return null
    }
  }
  return null
}

interface Transaction {
  result: string | null
  refund_order_id: string | null
  payment_id: string | null
  payment_type: string | null
  merchant_requested_order_id: string | number
  reference?: string
  session_id?: string
  track_id?: string
  isTerminalStatus?: boolean
  total_price: string | number
  currency_type: string
}

export async function fetchPaymentStatus(trackId: string, sessionId?: string, attempts = 3): Promise<Transaction | null> {
  const path = trackId ? `get-payment-status/${encodeURIComponent(trackId)}` : `get-payment-status?session_id=${encodeURIComponent(sessionId ?? '')}`
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await upayFetch('GET', path, undefined, 10000)
      if (!res.ok) {
        const text = await res.text()
        console.error('uPayments status check error:', res.status, text)
        if (res.status === 429) return null
        if (attempt < attempts) { await new Promise((r) => setTimeout(r, 1000 * attempt)); continue }
        return null
      }
      const json = (await res.json()) as { status: boolean; data?: { transaction?: Transaction } }
      if (!json.status || !json.data?.transaction) {
        if (attempt < attempts) { await new Promise((r) => setTimeout(r, 1000 * attempt)); continue }
        return null
      }
      return json.data.transaction
    } catch (e) {
      console.error('uPayments status check exception:', e)
      if (attempt < attempts) { await new Promise((r) => setTimeout(r, 1000 * attempt)); continue }
      return null
    }
  }
  return null
}

export async function refundOrder(
  orderId: number,
  amount: number,
  staffId: number,
  note: string,
  revision?: string,
): Promise<{ ok: boolean; error?: string; data?: { refundOrderId: string; refundArn: string } }> {
  const db = getDb()
  const order = db.prepare("SELECT upi_refund_order_id, upi_track_id, upi_reference, upi_session_id, total, upi_status FROM orders WHERE id = ?").get(orderId) as Record<string, unknown> | undefined
  if (!order) return { ok: false, error: 'Order not found' }
  if (order.upi_status !== 'paid') return { ok: false, error: 'Order is not in a paid state — cannot refund' }
  let refundOrderId = order.upi_refund_order_id as string | null
  if (!refundOrderId) {
    const status = await verifiedPayment(orderId, order, String(order.upi_track_id || ''))
    if (status?.result === 'CAPTURED') {
      refundOrderId = status.refund_order_id
      db.prepare('UPDATE orders SET upi_refund_order_id = ? WHERE id = ?').run(refundOrderId, orderId)
    }
  }
  if (!refundOrderId) return { ok: false, error: 'No refund_order_id available. Payment may not be completed.' }
  if (amount < 0.01 || amount > 99999999.99 || Math.round(amount * 100) / 100 !== amount) return { ok: false, error: 'Invalid gateway amount' }
  const requestId = reserveGatewayRefund(orderId, amount, staffId, note, revision)
  if (!requestId) return { ok: false, error: 'Order no longer available for refund' }
  try {
    const res = await upayFetch('POST', 'create-refund', JSON.stringify({ orderId: refundOrderId, totalPrice: amount }), 15000)
    const json = (await res.json()) as { status: boolean; message: string; data?: { orderId: string; refundOrderId: string; refundArn: string } }
    if (!res.ok || json.status !== true || !json.data?.refundOrderId) {
      if (json.status === false && (res.ok || (res.status >= 400 && res.status < 500 && ![408, 409].includes(res.status)))) {
        rejectGatewayRequest(orderId, requestId)
        return { ok: false, error: json.message || 'Refund rejected' }
      }
      return { ok: false, error: 'Refund unconfirmed. Check the payment provider before retrying.' }
    }
    db.prepare(`UPDATE refund_audit SET provider_reference=?, gateway_response=? WHERE id=? AND state='pending'`)
      .run(json.data.orderId || json.data.refundOrderId, JSON.stringify(json.data), requestId)
    return { ok: true, data: json.data }
  } catch {
    // A transport error does not prove the provider rejected the refund.
    return { ok: false, error: 'Refund unconfirmed. Check the payment provider before retrying.' }
  }
}

export async function refundCompleted(lookup: string, reference: string) {
  try {
    const res = await upayFetch('GET', `check-refund/${encodeURIComponent(lookup)}`, undefined, 15000)
    if (!res.ok) return false
    const json = await res.json() as { status: boolean; data?: { refund?: { order_id: string; is_refunded: boolean; status: string }[] } }
    const refunds = json.data?.refund
    return json.status === true && Array.isArray(refunds) && refunds.some(r =>
      r.order_id === reference && r.is_refunded === true && r.status === 'Completed')
  } catch { return false }
}

// Legacy rows lack a merchant reference. Ask for the stored checkout session
// directly: the transaction session can change and old track IDs came from callbacks.
export async function verifiedPayment(orderId: number, order: Record<string, unknown>, trackId: string, attempts = 3) {
  const session = String(order.upi_session_id || '')
  const lookupTrack = order.upi_reference ? trackId : ''
  if (!lookupTrack && !session) return null
  const transaction = await fetchPaymentStatus(lookupTrack, session, attempts)
  if (!transaction || String(transaction.merchant_requested_order_id) !== String(orderId) ||
      (order.upi_reference && transaction.reference !== order.upi_reference) ||
      transaction.currency_type !== 'KWD' || Math.round(Number(transaction.total_price) * 1000) !== Math.round(Number(order.total) * 1000)) return null
  return transaction
}
