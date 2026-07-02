import { fetchApi } from './core'
import type { Review, Coupon } from '../types'

export function getReviews(productId?: number, signal?: AbortSignal) {
  const qs = productId ? `?product_id=${productId}` : ''
  return fetchApi<Review[]>(`/reviews${qs}`, undefined, signal)
}

export function validateCoupon(code: string, cartTotal?: number) {
  const params = new URLSearchParams({ code })
  if (cartTotal != null) params.set('cart_total', String(cartTotal))
  return fetchApi<{ valid: boolean; coupon?: Coupon; reason?: string }>(`/coupons/validate?${params}`)
}

export function initiatePayment(data: {
  items: Array<{ product_id: number; variant_id?: number; quantity: number }>
  coupon_code?: string
  notes?: string
  address_id?: number
  address?: { label?: string; street: string; city: string; area: string; block: string; building?: string }
  phone?: string
}) {
  return fetchApi<{ url: string | null; order_id: number }>('/checkout', { method: 'POST', body: JSON.stringify(data) })
}
