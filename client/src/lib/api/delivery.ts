import type { AdminOrder } from '../types'
import { seenCourier } from './admin'
import { fetchApi } from './core'

export function estimateDeliveryFee(
  addressOrId: number | { area: string; block?: string; street: string; building?: string; city?: string; latitude?: number; longitude?: number },
  branchKey?: string,
  signal?: AbortSignal,
  login?: RequestInit,
) {
  const body = typeof addressOrId === 'number'
    ? { address_id: addressOrId, branch_key: branchKey }
    : { address: addressOrId, branch_key: branchKey }
  return fetchApi<{ fee: number; is_estimate: boolean; is_fallback: boolean; kuwait_address: boolean }>('/delivery/estimate', { ...login, method: 'POST', body: JSON.stringify(body) }, signal)
}

export function dispatchDelivery(order: AdminOrder, branchKey: string) {
  return fetchApi<{ delivery_id: string; tracking_url: string | null; fee: number | null; code: string }>(
    '/delivery/dispatch',
    { method: 'POST', headers: seenCourier(order), body: JSON.stringify({ order_id: order.id, branch_key: branchKey }) }
  )
}

export function checkDelivery(orderId: number, code: string) {
  return fetchApi<null>('/delivery/check', { method: 'POST', body: JSON.stringify({ order_id: orderId, code }) })
}

export function refreshDelivery(orderId: number) {
  return fetchApi<{ changed: boolean; delivery_status: string }>('/delivery/refresh', { method: 'POST', body: JSON.stringify({ order_id: orderId }) })
}

export function confirmBookingAbsent(orderId: number, reference: string, note: string) {
  return fetchApi<null>('/delivery/confirm-absent', { method: 'POST', body: JSON.stringify({ order_id: orderId, reference, note }) })
}

export function getKuwaitAreas() {
  return fetchApi<string[]>('/delivery/areas')
}

export function getKuwaitAreaData(areaName: string) {
  return fetchApi<{ name: string; blocks: string[]; streets: string[] }>(`/delivery/area/${encodeURIComponent(areaName)}`)
}
