import type { ApiResponse, Product, Category, Variant, Order, Address, Review, Coupon, AdminStats, AdminOrder, AdminUser, AdminReview, User, InstagramPost } from './types'

class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'HttpError'
    this.status = status
  }
}

export function getTokenFromStorage(): string | null {
  try {
    const raw = localStorage.getItem('token')
    if (!raw || raw === 'null' || raw === '""') return null
    try {
      return JSON.parse(raw)
    } catch {
      console.warn('getTokenFromStorage: stored token is not valid JSON, using raw value')
      return raw
    }
  } catch {
    return null
  }
}

const BASE = import.meta.env.VITE_API_BASE || '/api'

function authHeaders(): Record<string, string> {
  const token = getTokenFromStorage()
  if (token) return { Authorization: `Bearer ${token}` }
  return {}
}

async function fetchApi<T>(path: string, init?: RequestInit, signal?: AbortSignal): Promise<T> {
  const delays = [500, 1000]
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      const mergedInit = { ...init, signal }
      const mergedHeaders: Record<string, string> = { ...authHeaders() }
      if (!(init?.body instanceof FormData)) {
        mergedHeaders['Content-Type'] = 'application/json'
      }
      if (init?.headers) {
        if (init.headers instanceof Headers) {
          init.headers.forEach((v, k) => { mergedHeaders[k] = v })
        } else if (Array.isArray(init.headers)) {
          for (const [k, v] of init.headers) { mergedHeaders[k] = v }
        } else {
          Object.assign(mergedHeaders, init.headers)
        }
      }
      const res = await fetch(`${BASE}${path}`, { ...mergedInit, headers: mergedHeaders, credentials: 'include' })
      let text: string
      try {
        text = await res.text()
      } catch {
        throw new Error('Failed to read server response')
      }
      if (!res.ok) {
        try {
          const eb = JSON.parse(text) as ApiResponse<T>
          throw new HttpError(res.status, eb.error || `Server returned ${res.status}: ${res.statusText}`)
        } catch (e) {
          if (e instanceof SyntaxError) throw new HttpError(res.status, `Server returned ${res.status}: ${res.statusText}`)
          throw e
        }
      }
      let body: ApiResponse<T>
      try {
        body = JSON.parse(text) as ApiResponse<T>
      } catch {
        throw new Error('Invalid server response format')
      }
      if (!body.ok) throw new Error(body.error || 'Request failed')
      return body.data as T
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err
      if (signal?.aborted) throw new DOMException('Request was cancelled', 'AbortError')
      if (err instanceof HttpError && err.status >= 400 && err.status < 500) throw err
      if (attempt < delays.length) {
        console.warn(`fetchApi: ${path} failed (attempt ${attempt + 1}/${delays.length + 1}), retrying in ${delays[attempt]}ms...`)
        await new Promise(r => setTimeout(r, delays[attempt]))
      } else {
        throw err
      }
    }
  }
  throw new Error('Unexpected: loop exhausted without returning or throwing')
}

export async function loginApi(email: string, password: string) {
  return fetchApi<{ user: User; token: string }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  })
}

export async function signupApi(data: { email: string; password: string; name_ar: string; name_en: string; phone?: string; locale?: string }) {
  return fetchApi<{ user: User; token: string }>('/auth/signup', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export function logoutApi() {
  return fetchApi<null>('/auth/logout', { method: 'POST' })
}

export function getProducts(params?: Record<string, string>, signal?: AbortSignal) {
  const qs = params ? '?' + new URLSearchParams(params) : ''
  return fetchApi<Product[]>(`/products${qs}`, undefined, signal)
}

export function getFeaturedProducts(signal?: AbortSignal) {
  return fetchApi<Product[]>('/products/featured', undefined, signal)
}

export function getProduct(slug: string | number, signal?: AbortSignal) {
  return fetchApi<Product>(`/products/${slug}`, undefined, signal)
}

export function getCategories(signal?: AbortSignal) {
  return fetchApi<Category[]>('/categories', undefined, signal)
}

export function getProductVariants(slug: string | number, signal?: AbortSignal) {
  return fetchApi<Variant[]>(`/products/${slug}/variants`, undefined, signal)
}

export function getMyOrders(signal?: AbortSignal) {
  return fetchApi<Order[]>('/orders', undefined, signal)
}

export function createOrder(data: { items: Array<{ product_id: number; variant_id?: number; quantity: number }>; coupon_code?: string; notes?: string; address_id?: number }, signal?: AbortSignal) {
  return fetchApi<Order>('/orders', { method: 'POST', body: JSON.stringify(data) }, signal)
}

export function cancelMyOrder(id: number, signal?: AbortSignal) {
  return fetchApi<null>(`/orders/${id}/cancel`, { method: 'PATCH' }, signal)
}

export function getMyAddresses(signal?: AbortSignal) {
  return fetchApi<Address[]>('/addresses', undefined, signal)
}

export function createAddress(data: { label?: string; street: string; city: string; area?: string; block?: string; building?: string; is_default?: boolean }, signal?: AbortSignal) {
  return fetchApi<Address>('/addresses', { method: 'POST', body: JSON.stringify(data) }, signal)
}

export function updateAddress(id: number, data: Partial<{ label: string; street: string; city: string; area: string; is_default: boolean }>, signal?: AbortSignal) {
  return fetchApi<Address>(`/addresses/${id}`, { method: 'PUT', body: JSON.stringify(data) }, signal)
}

export function deleteAddress(id: number, signal?: AbortSignal) {
  return fetchApi<null>(`/addresses/${id}`, { method: 'DELETE' }, signal)
}

export function estimateDeliveryFee(addressId: number, branchKey?: string, signal?: AbortSignal) {
  return fetchApi<{ fee: number; is_estimate: boolean; is_fallback: boolean }>('/delivery/estimate', { method: 'POST', body: JSON.stringify({ address_id: addressId, branch_key: branchKey }) }, signal)
}

export function getReviews(productId?: number, signal?: AbortSignal) {
  const qs = productId ? `?product_id=${productId}` : ''
  return fetchApi<Review[]>(`/reviews${qs}`, undefined, signal)
}

export function getAdminStats(signal?: AbortSignal) {
  return fetchApi<AdminStats>('/admin/stats', undefined, signal)
}

export function getAdminProducts(q?: string, signal?: AbortSignal) {
  const qs = q ? `?q=${encodeURIComponent(q)}` : ''
  return fetchApi<Product[]>(`/admin/products${qs}`, undefined, signal)
}

export function createAdminProduct(data: Partial<Product>, signal?: AbortSignal) {
  return fetchApi<Product>('/admin/products', { method: 'POST', body: JSON.stringify(data) }, signal)
}

export function updateAdminProduct(id: number, data: Partial<Product>, signal?: AbortSignal) {
  return fetchApi<Product>(`/admin/products/${id}`, { method: 'PUT', body: JSON.stringify(data) }, signal)
}

export function deleteAdminProduct(id: number, signal?: AbortSignal) {
  return fetchApi<null>(`/admin/products/${id}`, { method: 'DELETE' }, signal)
}

export function getAdminOrders(status?: string, q?: string, signal?: AbortSignal) {
  const params = new URLSearchParams()
  if (status && status !== 'all') params.set('status', status)
  if (q) params.set('q', q)
  const qs = params.toString() ? `?${params}` : ''
  return fetchApi<AdminOrder[]>(`/admin/orders${qs}`, undefined, signal)
}

export function getAdminOrder(id: number) {
  return fetchApi<AdminOrder>(`/admin/orders/${id}`)
}

export function updateOrderStatus(id: number, status: string, signal?: AbortSignal) {
  return fetchApi<Order>(`/admin/orders/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }, signal)
}

export function getAdminCoupons(signal?: AbortSignal) {
  return fetchApi<Coupon[]>('/admin/coupons', undefined, signal)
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

export function getAdminUsers(signal?: AbortSignal) {
  return fetchApi<AdminUser[]>('/admin/users', undefined, signal)
}

export function updateUserWholesale(id: number, is_wholesale: boolean, signal?: AbortSignal) {
  return fetchApi<null>(`/admin/users/${id}/wholesale`, { method: 'PATCH', body: JSON.stringify({ is_wholesale }) }, signal)
}

export function createDraftOrder(data: { user_id: number; items: Array<{ product_id: number; variant_id?: number; quantity: number }>; payment_terms?: string; notes?: string }, signal?: AbortSignal) {
  return fetchApi<Order>('/admin/orders/draft', { method: 'POST', body: JSON.stringify(data) }, signal)
}

export function markOrderPaid(id: number, signal?: AbortSignal) {
  return fetchApi<null>(`/admin/orders/${id}/pay`, { method: 'PATCH' }, signal)
}

export async function uploadImages(files: FileList | File[], signal?: AbortSignal): Promise<string[]> {
  const formData = new FormData()
  for (let i = 0; i < files.length; i++) {
    formData.append('images', files[i])
  }
  return fetchApi<string[]>('/admin/upload', { method: 'POST', body: formData }, signal)
}

export function getAdminReviews(signal?: AbortSignal) {
  return fetchApi<AdminReview[]>('/admin/reviews', undefined, signal)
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

export function validateCoupon(code: string, cartTotal?: number) {
  const params = new URLSearchParams({ code })
  if (cartTotal != null) params.set('cart_total', String(cartTotal))
  return fetchApi<{ valid: boolean; coupon?: Coupon; reason?: string }>(`/coupons/validate?${params}`)
}

export function initiatePayment(data: { items: Array<{ product_id: number; variant_id?: number; quantity: number }>; coupon_code?: string; notes?: string; address_id?: number; phone?: string }) {
  return fetchApi<{ url: string | null; order_id: number }>('/checkout', { method: 'POST', body: JSON.stringify(data) })
}

export function getInstagramFeed(signal?: AbortSignal) {
  return fetchApi<InstagramPost[]>('/instagram/posts', undefined, signal)
}

export function getAdminInstagramPosts(signal?: AbortSignal) {
  return fetchApi<InstagramPost[]>('/admin/instagram/posts', undefined, signal)
}

export function saveAdminInstagramPosts(urls: string[], signal?: AbortSignal) {
  return fetchApi<{ posts: InstagramPost[]; errors?: string[] }>('/admin/instagram/posts', {
    method: 'POST',
    body: JSON.stringify({ urls }),
  }, signal)
}

export function deleteAdminInstagramPost(id: number, signal?: AbortSignal) {
  return fetchApi<null>(`/admin/instagram/posts/${id}`, { method: 'DELETE' }, signal)
}

export function updateAdminInstagramPostThumbnail(id: number, thumbnail_url: string, signal?: AbortSignal) {
  return fetchApi<InstagramPost>(`/admin/instagram/posts/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ thumbnail_url }),
  }, signal)
}

export function dispatchDelivery(orderId: number, branchKey?: string) {
  return fetchApi<{ delivery_id: string; tracking_url: string; fee: number; code: string }>(
    '/delivery/dispatch',
    { method: 'POST', body: JSON.stringify({ order_id: orderId, branch_key: branchKey }) }
  )
}

export function setDeliveryBranch(orderId: number, branchKey: string) {
  return fetchApi<{ branch_key: string }>(
    `/admin/orders/${orderId}/branch`,
    { method: 'PATCH', body: JSON.stringify({ branch_key: branchKey }) }
  )
}

export function cancelDeliveryApi(orderId: number, reason: string) {
  return fetchApi<null>(
    '/delivery/cancel',
    { method: 'POST', body: JSON.stringify({ order_id: orderId, reason }) }
  )
}

export function retryDeliveryApi(orderId: number) {
  return fetchApi<null>(
    '/delivery/retry',
    { method: 'POST', body: JSON.stringify({ order_id: orderId }) }
  )
}
