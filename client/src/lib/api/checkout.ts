import { fetchApi } from './core'
import type { Duties } from '../../../../server/lib/destinations'
import type { Address, CartItem, Order } from '../types'
import { cartLines } from '../pricing'
import { browserOrderSource } from '../orderSource'

// Leaving the form does not cancel a checkout or review on the server. Keep
// the response alive if consent changes while the shopper is navigating.
let submissions = 0
const listeners = new Set<() => void>()
export function subscribeSubmissions(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export function hasPendingSubmission() { return submissions > 0 }

async function submit<T>(path: string, data: unknown, init?: RequestInit) {
  submissions++
  if (submissions === 1) listeners.forEach(listener => listener())
  try {
    return await fetchApi<T>(path, { ...init, method: 'POST', body: JSON.stringify(data) })
  } finally {
    submissions--
    if (!submissions) listeners.forEach(listener => listener())
  }
}

export function getMyReviewStatus(productId: number, signal: AbortSignal, headers?: HeadersInit) {
  return fetchApi<'pending' | 'approved' | null>(`/reviews/mine?product_id=${productId}`, { cache: 'no-store', headers }, signal)
}

export function validateCoupon(code: string, items: CartItem[], phone: string) {
  return fetchApi<{ subtotal: number; discount: number; skipped: boolean }>('/coupons/validate', {
    method: 'POST', body: JSON.stringify({ code, items: cartLines(items), phone }),
  })
}

export function initiatePayment(data: {
  buy_now?: true
  cash_attempt?: string
  locale?: 'ar' | 'en'
  payment_method?: Order['payment_method']
  items: Array<{ product_id: number; variant_id?: number; quantity: number }>
  coupon_code?: string
  expected_total?: number
  expected_duties?: Duties
  expected_prices: { price: number; list_price: number | null }[]
  notes?: string
  address_id?: number
  /** The saved address as the shopper saw it. The server refuses the order if it has changed since. */
  expected_address?: Address
  address?: { label?: string; street: string; city: string; area: string; block?: string; building?: string; floor?: string; apartment?: string; latitude?: number; longitude?: number; country?: string; recipient?: string; region?: string; postal_code?: string }
  guest_email?: string
  guest_name?: string
  phone?: string
}, login?: RequestInit) {
  return submit<{ url: string | null; order_id: number; payment_method?: 'online' } |
    { order_id: number; payment_method: 'cash_on_delivery'; sig: string }>('/checkout', { ...data, ...browserOrderSource() }, login)
}

export function getPaymentStatus(orderId: string, sig: string) {
  const params = new URLSearchParams({ order_id: orderId, sig })
  return fetchApi<{
    status: 'success' | 'pending' | 'cancelled' | 'review' | 'cash_on_delivery' | 'cash_paid' | 'refunded' | 'refund_pending'
    buy_now?: { product_id: number; variant_id: number | null; quantity: number }
    address_id?: number | null
  }>(`/payment/status?${params}`)
}

export function createReview(data: { product_id: number; rating: number; comment?: string }, headers?: HeadersInit) {
  return submit<{ id: number }>('/reviews', data, { headers })
}

export function getPaymentOrderItems(orderId: string, sig: string) {
  const params = new URLSearchParams({ order_id: orderId, sig })
  return fetchApi<{ order_id: number; total: number; items: { product_id: number; sku: string; quantity: number; unit_price: number; name_en: string; name_ar: string; variant_name_en: string | null; variant_name_ar: string | null }[] }>(`/payment/order-items?${params}`)
}

export function createGuestReview(data: { order_id: string; sig: string; product_id: number; rating: number; comment?: string }) {
  return submit<{ id: number }>('/reviews/guest', data, { credentials: 'omit' })
}
