import { fetchApi, fetchPage, request } from './core'
import type { OrderStatus } from '../config'
import type { ApiResponse, OrderQueue, RefundMethod, ReturnedItem } from '../types'
import type { Address, Product, AdminOrder, Order, Coupon, AdminCustomer, CustomerOrder, AdminReview, Category, AdminStats, InstagramPost, BlogPost, AdminVariant } from '../types'

export function createAdminVariant(productId: number, data: { name_ar: string; name_en: string; sku: string; price?: number; stock?: number; wholesale_price?: number }, signal?: AbortSignal) {
  return fetchApi<AdminVariant>(`/admin/products/${productId}/variants`, { method: 'POST', body: JSON.stringify(data) }, signal)
}

export function updateAdminVariant(id: number, data: Partial<Pick<AdminVariant, 'name_ar' | 'name_en' | 'price' | 'stock' | 'wholesale_price'>> & { stock_was?: number }, signal?: AbortSignal) {
  return fetchApi<AdminVariant>(`/admin/variants/${id}`, { method: 'PUT', body: JSON.stringify(data) }, signal)
}

export function deleteAdminVariant(id: number, signal?: AbortSignal) {
  return fetchApi<null>(`/admin/variants/${id}`, { method: 'DELETE' }, signal)
}

export function getAdminStats(signal?: AbortSignal) {
  return fetchApi<AdminStats>('/admin/stats', undefined, signal)
}

export function getAdminProducts(q?: string, page?: number, limit?: number, signal?: AbortSignal) {
  const params = new URLSearchParams()
  if (q) params.set('q', q)
  if (page) params.set('page', String(page))
  if (limit) params.set('limit', String(limit))
  const qs = params.toString() ? `?${params}` : ''
  return fetchApi<Product[]>(`/admin/products${qs}`, undefined, signal)
}

/** The stock screen. A product counts as low when any of its sizes has fewer than 5 bottles left. */
export function getAdminStock(page: number, signal: AbortSignal, q: string, low: boolean) {
  const params = new URLSearchParams({ page: String(page), limit: '20' })
  if (q) params.set('q', q)
  if (low) params.set('low', '1')
  return fetchPage<Product>(`/admin/products?${params}`, signal)
}

export async function getAdminProduct(id: number, signal?: AbortSignal) {
  const { data: [product] } = await fetchPage<Product>(`/admin/products?id=${id}`, signal)
  if (product?.id !== id) throw new Error('Product not found')
  return product
}

export function createAdminProduct(data: Partial<Omit<Product, 'images'>> & { images?: string[] }, signal?: AbortSignal) {
  return fetchApi<Product>('/admin/products', { method: 'POST', body: JSON.stringify(data) }, signal)
}

export function updateAdminProduct(id: number, data: Partial<Product> & { stock_was?: number }, signal?: AbortSignal) {
  return fetchApi<Product>(`/admin/products/${id}`, { method: 'PUT', body: JSON.stringify(data) }, signal)
}

export function deleteAdminProduct(id: number, signal?: AbortSignal) {
  return fetchApi<null>(`/admin/products/${id}`, { method: 'DELETE' }, signal)
}

export type OrderFilters = {
  // The work queue, every order with the filters below, or the cash orders whose money Armada still holds.
  view: 'queue' | 'all' | 'settlement'
  q: string
  status: OrderStatus | 'all'
  payment_method: Order['payment_method'] | 'all'
  payment_status: Order['payment_status'] | 'all'
  settlement_status: NonNullable<AdminOrder['settlement_status']> | 'all'
  destination: 'kuwait' | 'international' | 'all'
}

/** A search from the work queue looks through every order, including the ones no longer in the queue. */
export async function getAdminOrders(page: number, signal: AbortSignal, { view, q, ...filters }: OrderFilters) {
  const params = new URLSearchParams({ page: String(page) })
  if (view === 'all') {
    for (const [key, value] of Object.entries(filters)) if (value !== 'all') params.set(key, value)
  } else if (view === 'settlement' || !q) {
    params.set('view', view)
    params.set('limit', '100')
  }
  const { data, total, limit, queues, settlements }: ApiResponse<AdminOrder[]> & { queues?: Partial<Record<OrderQueue, number>>; settlements?: number } =
    // Access logs keep the address, and a search can be a name, an email address or a phone number.
    await request<AdminOrder[]>(`/admin/orders?${params}`, q ? { headers: { 'X-Order-Search': encodeURIComponent(q) } } : undefined, signal)
  if (!Array.isArray(data) || typeof total !== 'number') throw new Error('Invalid page response')
  return { data, total, limit, queues, settlements }
}

/** Cash orders waiting for a transfer from Armada. One request can record up to 100 of them. */
export function getPendingSettlements(page: number, signal: AbortSignal) {
  return fetchPage<AdminOrder>(`/admin/orders?view=settlement&limit=100&page=${page}`, signal)
}

export function receiveSettlements(order_ids: number[], received_on: string) {
  return fetchApi<null>('/admin/orders/settlements', { method: 'POST', body: JSON.stringify({ order_ids, received_on }) })
}

export function getAdminOrder(id: number, signal?: AbortSignal) {
  return fetchApi<AdminOrder>(`/admin/orders/${id}`, undefined, signal)
}

/** Identifies the order as staff saw it. The server refuses a change to a newer one. */
const seen = ({ history }: AdminOrder) => ({ 'If-Match': `"${history?.[0]?.id ?? 0}"` })

/** The newest event that concerns the courier. */
export const courierEvent = ({ history }: AdminOrder) => history?.find(h => h.field !== 'invoice' && h.field !== 'settlement')?.id ?? 0

/** Identifies the courier attempt staff saw. A refused booking adds no event, so the attempt number counts too. */
export const seenCourier = (order: AdminOrder) => ({ 'If-Match': `"${order.delivery_retry_attempt ?? 0}-${courierEvent(order)}"` })

export function updateOrderStatus(order: AdminOrder, status: string, signal?: AbortSignal) {
  return fetchApi<Order>(`/admin/orders/${order.id}/status`, { method: 'PATCH', headers: seenCourier(order), body: JSON.stringify({ status }) }, signal)
}

export function getAdminCoupons(page: number, signal: AbortSignal) {
  return fetchPage<Coupon>(`/admin/coupons?page=${page}`, signal)
}

export function createAdminCoupon(data: Partial<Coupon>, signal?: AbortSignal) {
  return fetchApi<Coupon>('/admin/coupons', { method: 'POST', body: JSON.stringify(data) }, signal)
}

export function updateAdminCoupon(id: number, data: Partial<Coupon>, signal?: AbortSignal) {
  return fetchApi<Coupon>(`/admin/coupons/${id}`, { method: 'PATCH', body: JSON.stringify(data) }, signal)
}

export function deleteAdminCoupon(id: number, signal?: AbortSignal) {
  return fetchApi<null>(`/admin/coupons/${id}`, { method: 'DELETE' }, signal)
}

export function getAdminCustomers(page: number, signal: AbortSignal, q: string) {
  // Access logs keep the address, and a search can be a name or a phone number.
  return fetchPage<AdminCustomer>(`/admin/customers?page=${page}`, signal, q ? { 'X-Customer-Search': encodeURIComponent(q) } : undefined)
}

export function getAdminCustomer(id: number, signal?: AbortSignal) {
  return fetchApi<AdminCustomer & { orders: CustomerOrder[] }>(`/admin/customers/${id}`, undefined, signal)
}

type ManualOption = Pick<Product, 'id' | 'name_ar' | 'name_en'> & {
  price: number | null; list_price: number | null; wholesale_price: number | null; wholesale_list_price: number | null
}

export function getDraftOptions() {
  return fetchApi<{
    users: Pick<AdminCustomer, 'id' | 'name_en' | 'name_ar' | 'email' | 'is_wholesale'>[]
    products: ManualOption[]
    variants: (ManualOption & { product_id: number })[]
  }>('/admin/orders/draft/options')
}

export type DraftAddress = Omit<Address, 'user_id' | 'latitude' | 'longitude'>

export function getDraftAddresses(userId: number) {
  return fetchApi<DraftAddress[]>(`/admin/orders/draft/addresses/${userId}`)
}

export function updateUserWholesale(id: number, is_wholesale: boolean, signal?: AbortSignal) {
  return fetchApi<null>(`/admin/users/${id}/wholesale`, { method: 'PATCH', body: JSON.stringify({ is_wholesale }) }, signal)
}

export function createDraftOrder(data: {
  attempt: string
  user_id: number; price_type: 'retail' | 'wholesale'; expected_subtotal: number
  payment_method: 'online' | 'cash_on_delivery'; address_id?: number
  expected_prices: { price: number; list_price: number | null }[]
  items: Array<{ product_id: number; variant_id?: number; quantity: number }>; notes?: string
}, signal?: AbortSignal) {
  return fetchApi<Order & { already_created: boolean }>('/admin/orders/draft', { method: 'POST', body: JSON.stringify(data) }, signal)
}

export function markOrderPaid(id: number, signal?: AbortSignal) {
  return fetchApi<null>(`/admin/orders/${id}/pay`, { method: 'PATCH' }, signal)
}

type OrderAction = { action: 'refusal' } | { action: 'clear-cash-block'; phone?: string | null }
  | { action: 'check-refund'; reference?: string }
  | { action: 'returns'; branch: string; sealed: true; requested?: string } & ({ kind: 'full' } | { kind: 'partial'; items: ReturnedItem[] })
  | { action: 'refunds'; amount: number; method: RefundMethod; note: string }
  | { action: 'gateway'; amount: number; note: string }
  | { action: 'cash-payment'; payment_status: 'pending' | 'paid'; note: string }

export function submitOrderAction(order: AdminOrder, { action, ...data }: OrderAction) {
  const { id } = order
  const gateway = action === 'gateway'
  return fetchApi(gateway ? '/payment/refund' : `/admin/orders/${id}/${action}`, {
    method: 'POST', headers: seen(order),
    body: JSON.stringify(gateway ? { ...data, order_id: id } : data),
  })
}

export function getAdminReviews(page: number, signal: AbortSignal) {
  return fetchPage<AdminReview>(`/admin/reviews?page=${page}`, signal)
}

export function approveAdminReview(id: number) {
  return fetchApi<null>(`/admin/reviews/${id}/approve`, { method: 'POST' })
}

export function deleteAdminReview(id: number, signal?: AbortSignal) {
  return fetchApi<null>(`/admin/reviews/${id}`, { method: 'DELETE' }, signal)
}

export function getAdminCategories(signal?: AbortSignal) {
  return fetchApi<Category[]>('/admin/categories', undefined, signal)
}

export function createAdminCategory(data: { name_ar: string; name_en: string; slug: string; parent_id?: number }, signal?: AbortSignal) {
  return fetchApi<Category>('/admin/categories', { method: 'POST', body: JSON.stringify(data) }, signal)
}

export function updateAdminCategory(id: number, data: { name_ar: string; name_en: string; slug: string; parent_id?: number | null }, signal?: AbortSignal) {
  return fetchApi<Category>(`/admin/categories/${id}`, { method: 'PUT', body: JSON.stringify(data) }, signal)
}

export function deleteAdminCategory(id: number, signal?: AbortSignal) {
  return fetchApi<null>(`/admin/categories/${id}`, { method: 'DELETE' }, signal)
}

export function getInstagramFeed(signal?: AbortSignal) {
  return fetchApi<InstagramPost[]>('/instagram/posts', undefined, signal)
}

export function getAdminInstagramPosts(signal?: AbortSignal) {
  return fetchApi<InstagramPost[]>('/admin/instagram/posts', undefined, signal)
}

export function saveAdminInstagramPosts(urls: string[], signal?: AbortSignal) {
  return fetchApi<{ posts: InstagramPost[]; errors?: string[] }>('/admin/instagram/posts', { method: 'POST', body: JSON.stringify({ urls }) }, signal)
}

export function deleteAdminInstagramPost(id: number, signal?: AbortSignal) {
  return fetchApi<null>(`/admin/instagram/posts/${id}`, { method: 'DELETE' }, signal)
}

export function updateAdminInstagramPostThumbnail(id: number, thumbnail_url: string, signal?: AbortSignal) {
  return fetchApi<InstagramPost>(`/admin/instagram/posts/${id}`, { method: 'PATCH', body: JSON.stringify({ thumbnail_url }) }, signal)
}

export function getAdminBlogPosts(signal?: AbortSignal) {
  return fetchApi<BlogPost[]>('/admin/blog', undefined, signal)
}

export function createAdminBlogPost(data: Partial<BlogPost>, signal?: AbortSignal) {
  return fetchApi<BlogPost>('/admin/blog', { method: 'POST', body: JSON.stringify(data) }, signal)
}

export function updateAdminBlogPost(id: number, data: Partial<BlogPost>, signal?: AbortSignal) {
  return fetchApi<BlogPost>(`/admin/blog/${id}`, { method: 'PUT', body: JSON.stringify(data) }, signal)
}

export function deleteAdminBlogPost(id: number, signal?: AbortSignal) {
  return fetchApi<null>(`/admin/blog/${id}`, { method: 'DELETE' }, signal)
}
