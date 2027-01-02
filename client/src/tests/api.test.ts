import { afterEach, expect, it, vi } from 'vitest'
import { initiatePayment } from '../lib/api/checkout'
import { getMyOrders } from '../lib/api/orders'
import { getAdminStock } from '../lib/api/admin'
import { getProducts, getServices } from '../lib/api/products'
import { fetchPdf } from '../lib/api/core'

afterEach(() => { vi.restoreAllMocks() })

it('can load products past the server page cap without dropping filters', async () => {
  const send = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ ok: true, data: Array.from({ length: 100 }, (_, id) => ({ id })), total: 101 }))
    .mockResolvedValueOnce(Response.json({ ok: true, data: [{ id: 100 }], total: 101 }))
  expect(await getProducts({ category: '3', limit: '200' })).toHaveLength(101)
  expect(String(send.mock.calls[1][0])).toContain('category=3')
  expect(String(send.mock.calls[1][0])).toContain('offset=100')
})

it('loads all services in order across pages, even when the next page overlaps', async () => {
  const { signal } = new AbortController()
  const send = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ ok: true, data: [{ id: 3 }, { id: 2 }], total: 3 }))
    .mockResolvedValueOnce(Response.json({ ok: true, data: [{ id: 2 }, { id: 1 }], total: 4 }))
  expect((await getServices(signal)).map(service => service.id)).toEqual([3, 2, 1])
  expect(String(send.mock.calls[1][0])).toContain('category_slug=services')
  expect(String(send.mock.calls[1][0])).toContain('offset=2')
  expect(send.mock.calls[1][1]?.signal).toBe(signal)
})

it('does not submit another order after losing the checkout response', async () => {
  const send = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Disconnected'))
  await expect(initiatePayment({ items: [{ product_id: 1, quantity: 1 }], expected_prices: [{ price: 12, list_price: null }] })).rejects.toThrow('Disconnected')
  expect(send).toHaveBeenCalledTimes(1)
})

it('keeps the full order count for Load More, including after a transient read failure', async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('Disconnected'))
    .mockResolvedValueOnce(Response.json({ ok: true, data: [{ id: 11 }], total: 11, page: 2, limit: 10 }))
  expect(await getMyOrders(undefined, 2)).toMatchObject({ data: [{ id: 11 }], total: 11 })
})

it('reports a failed admin catalogue request instead of rendering undefined products', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ok: false, error: 'Unavailable' }, { status: 400 }))
  await expect(getAdminStock(1, new AbortController().signal, '', false)).rejects.toThrow('Unavailable')
})

it('ends an expired session even if the rest of the invoice answer never arrives', async () => {
  localStorage.setItem('token', JSON.stringify('expired'))
  const stalled = new ReadableStream({ start: controller => controller.error(new TypeError('Disconnected')) })
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(stalled, { status: 401 }))
  await expect(fetchPdf('/admin/orders/21/invoice')).rejects.toMatchObject({ status: 401 })
  await vi.waitFor(() => expect(localStorage.getItem('token')).toBeNull())
})
