import { fetchApi, fetchPage } from './core'
import type { Order, Address } from '../types'
import type { OrderStatus } from '../config'
import type { Destination, Duties } from '../../../../server/lib/destinations'

export type Tracking = {
  id: number
  status: OrderStatus
  delivery_tracking_url: string | null
  country: string
  duties: Duties | null
  estimate: Destination['estimate'] | null
  steps: { status: OrderStatus; time: string }[]
}

export function getTracking(id: number, sig: string, signal: AbortSignal) {
  const query = sig ? `?${new URLSearchParams({ sig })}` : ''
  return fetchApi<Tracking>(`/orders/${id}/tracking${query}`, undefined, signal)
}

export function getMyOrders(signal?: AbortSignal, page = 1, limit = 10, headers?: HeadersInit) {
  return fetchPage<Order>(`/orders?page=${page}&limit=${limit}`, signal, headers)
}

export function createOrder(data: { items: Array<{ product_id: number; variant_id?: number; quantity: number }>; coupon_code?: string; notes?: string; address_id?: number }, signal?: AbortSignal) {
  return fetchApi<Order>('/orders', { method: 'POST', body: JSON.stringify(data) }, signal)
}

export function cancelMyOrder(id: number, headers?: HeadersInit) {
  return fetchApi<null>(`/orders/${id}/cancel`, { method: 'PATCH', headers })
}

export function getMyAddresses(signal?: AbortSignal, headers?: HeadersInit) {
  return fetchApi<Address[]>('/addresses', { headers }, signal)
}

export function createAddress(data: { label?: string; street: string; city: string; area?: string; block?: string; building?: string; is_default?: boolean; latitude?: number; longitude?: number; country?: string; recipient?: string; region?: string; postal_code?: string }, headers?: HeadersInit) {
  return fetchApi<Address>('/addresses', { method: 'POST', headers, body: JSON.stringify(data) })
}

export function updateAddress(id: number, data: Partial<{ label: string; street: string; city: string; area: string; block: string; building: string; is_default: boolean; latitude: number; longitude: number; recipient: string; region: string; postal_code: string }>, headers?: HeadersInit) {
  return fetchApi<Address>(`/addresses/${id}`, { method: 'PUT', headers, body: JSON.stringify(data) })
}

export function deleteAddress(id: number, headers?: HeadersInit) {
  return fetchApi<null>(`/addresses/${id}`, { method: 'DELETE', headers })
}
