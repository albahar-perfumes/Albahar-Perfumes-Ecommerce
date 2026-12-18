import { fetchApi } from './core'
import type { Review, CartItem, Order } from '../types'
import { cartLines } from '../pricing'
import { browserOrderSource } from '../orderSource'

export function getReviews(productId?: number, signal?: AbortSignal) {
  const qs = productId ? `?product_id=${productId}` : ''
  return fetchApi<Review[]>(`/reviews${qs}`, undefined, signal)
}

export function validateCoupon(code: string, items: CartItem[], phone: string) {
  return fetchApi<{ subtotal: number; discount: number; skipped: boolean }>('/coupons/validate', {
    method: 'POST', body: JSON.stringify({ code, items: cartLines(items), phone }),
  })
}

export function initiatePayment(data: {
  locale?: 'ar' | 'en'
  payment_method?: Order['payment_method']
  items: Array<{ product_id: number; variant_id?: number; quantity: number }>
  coupon_code?: string
  expected_total?: number
  expected_prices: { price: number; list_price: number | null }[]
  notes?: string
  address_id?: number
  address?: { label?: string; street: string; city: string; area: string; block?: string; building?: string; floor?: string; apartment?: string; latitude?: number; longitude?: number }
  guest_email?: string
  guest_name?: string
  phone?: string
}) {
  return fetchApi<{ url: string | null; order_id: number; payment_method?: 'online' } |
    { order_id: number; payment_method: 'cash_on_delivery'; sig: string }>('/checkout', {
    method: 'POST', body: JSON.stringify({ ...data, ...browserOrderSource() }),
  })
}

export function getPaymentStatus(orderId: string, sig: string) {
  const params = new URLSearchParams({ order_id: orderId, sig })
  return fetchApi<{ status: 'success' | 'pending' | 'cancelled' | 'review' | 'cash_on_delivery' | 'cash_paid' | 'refunded' | 'refund_pending' }>(`/payment/status?${params}`)
}

export function createReview(data: { product_id: number; rating: number; comment?: string }) {
  return fetchApi<Review>('/reviews', { method: 'POST', body: JSON.stringify(data) })
}

export function getPaymentOrderItems(orderId: string, sig: string) {
  const params = new URLSearchParams({ order_id: orderId, sig })
  return fetchApi<{ order_id: number; total: number | null; items: { product_id: number; sku: string; quantity: number; unit_price: number; name_en: string; name_ar: string; variant_name_en: string | null; variant_name_ar: string | null }[] }>(`/payment/order-items?${params}`)
}

export function createGuestReview(data: { order_id: string; sig: string; product_id: number; rating: number; comment?: string }) {
  return fetchApi<Review>('/reviews/guest', { method: 'POST', body: JSON.stringify(data) })
}
