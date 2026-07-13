import { fetchApi } from './core'

export function estimateDeliveryFee(
  addressOrId: number | { area: string; block?: string; street: string; building?: string; city?: string; latitude?: number; longitude?: number },
  branchKey?: string,
  signal?: AbortSignal,
) {
  const body = typeof addressOrId === 'number'
    ? { address_id: addressOrId, branch_key: branchKey }
    : { address: addressOrId, branch_key: branchKey }
  return fetchApi<{ fee: number; is_estimate: boolean; is_fallback: boolean }>('/delivery/estimate', { method: 'POST', body: JSON.stringify(body) }, signal)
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

export function getKuwaitAreas() {
  return fetchApi<string[]>('/delivery/areas')
}

export function getKuwaitAreaData(areaName: string) {
  return fetchApi<{ name: string; blocks: string[]; streets: string[] }>(`/delivery/area/${encodeURIComponent(areaName)}`)
}
