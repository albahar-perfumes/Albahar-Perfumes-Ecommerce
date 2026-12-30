import type { AdminDestination, Country, Destination, ExportQuote, ProductShipping } from '../../../../server/lib/destinations'
import type { AdminOrder, CartItem, CustomsStatus } from '../types'
import { cartLines } from '../pricing'
import { seenCourier } from './admin'
import { fetchApi } from './core'

export type OpenDestination = Pick<AdminDestination, 'country' | 'estimate' | 'duties'>

/** The countries abroad that shoppers can choose now. */
export function getDestinations(signal: AbortSignal) {
  return fetchApi<OpenDestination[]>('/shipping/destinations', undefined, signal)
}

export function quoteShipping(country: Country, items: ReturnType<typeof cartLines>, signal: AbortSignal) {
  return fetchApi<ExportQuote>('/shipping/quote', { method: 'POST', body: JSON.stringify({ country, items }) }, signal)
}

/** Changes only when the products or their quantities change, unlike the cart, which every price check replaces. */
export const shippingLines = (items: CartItem[]) => JSON.stringify(cartLines(items))

export function getAdminDestinations(signal?: AbortSignal) {
  return fetchApi<{ ready: boolean; destinations: AdminDestination[] }>('/admin/destinations', undefined, signal)
}

export function saveDestination(country: Country, revision: number, destination: Destination) {
  return fetchApi<AdminDestination>(`/admin/destinations/${country}`, { method: 'PUT', body: JSON.stringify({ revision, destination }) })
}

function shipment<T = null>({ id }: AdminOrder, step = '', body?: object, headers?: HeadersInit) {
  return fetchApi<T>(`/admin/orders/${id}/shipment${step}`, { method: 'POST', headers, body: body && JSON.stringify(body) })
}

export const bookShipment = (order: AdminOrder) => shipment<{ number: string }>(order, '', undefined, seenCourier(order))
/** Finishes a booking whose answer was lost, with the number staff found in the Pack N Move portal. */
export const linkShipment = (order: AdminOrder, number: string) => shipment(order, '/link', { number, reference: order.booking_reference })
export const refreshShipment = (order: AdminOrder) => shipment<{ changed: boolean; delivery_status: string; title: string }>(order, '/refresh')
export const settleCancellation = (order: AdminOrder, approved: boolean, note: string) =>
  shipment(order, '/cancellation', { number: order.delivery_id, request: order.cancel_request, approved, note })

export function setCustomsStatus({ id, booking_reference: reference }: AdminOrder, status: CustomsStatus) {
  return fetchApi<null>(`/admin/orders/${id}/customs`, { method: 'POST', body: JSON.stringify({ status, reference }) })
}

export type SavedShipping = { shipping: ProductShipping; revision: number }
export function getProductShipping(id: number, signal?: AbortSignal) {
  return fetchApi<SavedShipping | null>(`/admin/products/${id}/shipping`, undefined, signal)
}

export function saveProductShipping(id: number, revision: number, shipping: ProductShipping) {
  return fetchApi<SavedShipping>(`/admin/products/${id}/shipping`, { method: 'PUT', body: JSON.stringify({ revision, shipping }) })
}
