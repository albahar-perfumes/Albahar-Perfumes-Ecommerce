import { fetchApi } from './core'
import type { Order, Address } from '../types'

export function getMyOrders(signal?: AbortSignal, page = 1, limit = 10) {
  return fetchApi<Order[]>(`/orders?page=${page}&limit=${limit}`, undefined, signal)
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

export function createAddress(data: { label?: string; street: string; city: string; area?: string; block?: string; building?: string; is_default?: boolean; latitude?: number; longitude?: number }, signal?: AbortSignal) {
  return fetchApi<Address>('/addresses', { method: 'POST', body: JSON.stringify(data) }, signal)
}

export function updateAddress(id: number, data: Partial<{ label: string; street: string; city: string; area: string; block: string; building: string; is_default: boolean; latitude: number; longitude: number }>, signal?: AbortSignal) {
  return fetchApi<Address>(`/addresses/${id}`, { method: 'PUT', body: JSON.stringify(data) }, signal)
}

export function deleteAddress(id: number, signal?: AbortSignal) {
  return fetchApi<null>(`/addresses/${id}`, { method: 'DELETE' }, signal)
}
