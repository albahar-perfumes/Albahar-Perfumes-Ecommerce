import { createHmac, timingSafeEqual } from 'node:crypto'
import type Database from 'better-sqlite3'
import { getDb } from '../../db/index.js'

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
      if (attempt < maxRetries) { await new Promise((r) => setTimeout(r, 1000 * attempt)); continue }
      return null
    }
  }
  return null
}

export async function fetchPaymentStatus(
  trackId: string,
): Promise<{ result: string; refund_order_id: string; payment_id: string; payment_type: string; merchant_requested_order_id?: string } | null> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await upayFetch('GET', `get-payment-status/${encodeURIComponent(trackId)}`, undefined, 10000)
      if (!res.ok) {
        const text = await res.text()
        console.error('uPayments status check error:', res.status, text)
        if (attempt < 3) { await new Promise((r) => setTimeout(r, 1000 * attempt)); continue }
        return null
      }
      const json = (await res.json()) as { status: boolean; data?: { transaction?: { result: string; refund_order_id: string; payment_id: string; payment_type: string; merchant_requested_order_id?: string } } }
      if (!json.status || !json.data?.transaction) {
        if (attempt < 3) { await new Promise((r) => setTimeout(r, 1000 * attempt)); continue }
        return null
      }
      return {
        result: json.data.transaction.result,
        refund_order_id: json.data.transaction.refund_order_id,
        payment_id: json.data.transaction.payment_id,
        payment_type: json.data.transaction.payment_type,
        merchant_requested_order_id: json.data.transaction.merchant_requested_order_id,
      }
    } catch (e) {
      console.error('uPayments status check exception:', e)
      if (attempt < 3) { await new Promise((r) => setTimeout(r, 1000 * attempt)); continue }
      return null
    }
  }
  return null
}

export async function verifyWithRetry(
  trackId: string,
  orderId: number,
  maxRetries = 3,
  baseDelayMs = 2000,
): Promise<{ verified: boolean; statusData: Awaited<ReturnType<typeof fetchPaymentStatus>> }> {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const statusData = await fetchPaymentStatus(trackId)
    // A track_id arrives via untrusted webhook/redirect params; refuse one that belongs to another order.
    if (statusData?.merchant_requested_order_id && statusData.merchant_requested_order_id !== String(orderId)) {
      console.error(`verifyWithRetry: track ${trackId} belongs to order ${statusData.merchant_requested_order_id}, not ${orderId}`)
      return { verified: false, statusData: null }
    }
    if (statusData) return { verified: true, statusData }
    console.warn(`verifyWithRetry attempt ${attempt}/${maxRetries} failed for order ${orderId}, retrying in ${baseDelayMs}ms...`)
    if (attempt < maxRetries) await new Promise((r) => setTimeout(r, baseDelayMs * attempt))
  }
  return { verified: false, statusData: null }
}

export async function refundOrder(
  orderId: number,
  amount: number,
): Promise<{ ok: boolean; error?: string; data?: { refundOrderId: string; refundArn: string } }> {
  const db = getDb()
  const order = db.prepare("SELECT upi_refund_order_id, upi_track_id, upi_result, total, upi_status FROM orders WHERE id = ?").get(orderId) as Record<string, unknown> | undefined
  if (!order) return { ok: false, error: 'Order not found' }
  if (order.upi_status !== 'paid') return { ok: false, error: 'Order is not in a paid state — cannot refund' }
  let refundOrderId = order.upi_refund_order_id as string | null
  if (!refundOrderId && order.upi_track_id) {
    const status = await fetchPaymentStatus(order.upi_track_id as string)
    if (status) {
      refundOrderId = status.refund_order_id
      db.prepare('UPDATE orders SET upi_refund_order_id = ? WHERE id = ?').run(refundOrderId, orderId)
    }
  }
  if (!refundOrderId) return { ok: false, error: 'No refund_order_id available. Payment may not be completed.' }
  if (amount <= 0 || amount > Number(order.total)) return { ok: false, error: `Amount must be between 0.001 and ${order.total}` }
  try {
    const res = await upayFetch('POST', 'create-refund', JSON.stringify({ orderId: refundOrderId, totalPrice: amount }), 15000)
    const json = (await res.json()) as { status: boolean; message: string; data?: { orderId: string; refundOrderId: string; refundArn: string } }
    if (!json.status) return { ok: false, error: json.message || 'Refund request failed' }
    return { ok: true, data: json.data }
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Refund API call failed'
    return { ok: false, error: msg }
  }
}

export function updateUpiFields(db: Database.Database, orderId: number, fields: Record<string, string>): void {
  const assign: string[] = []
  const params: unknown[] = []
  for (const [key, value] of Object.entries(fields)) {
    if (value) {
      assign.push(`${key} = ?`)
      params.push(value)
    }
  }
  if (assign.length > 0) {
    params.push(orderId)
    db.prepare(`UPDATE orders SET ${assign.join(', ')} WHERE id = ?`).run(...params)
  }
}
