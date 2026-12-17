import { fetchApi, fetchPage } from './core'
import type { Order, Address } from '../types'
import type { OrderStatus } from '../config'

export type Tracking = {
  id: number
  status: OrderStatus
  delivery_tracking_url: string | null
  steps: { status: OrderStatus; time: string }[]
}

export function getTracking(id: number, sig: string, signal: AbortSignal) {
  const query = sig ? `?${new URLSearchParams({ sig })}` : ''
  return fetchApi<Tracking>(`/orders/${id}/tracking${query}`, undefined, signal)
}

export function getMyOrders(signal?: AbortSignal, page = 1, limit = 10) {
  return fetchPage<Order>(`/orders?page=${page}&limit=${limit}`, signal)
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
