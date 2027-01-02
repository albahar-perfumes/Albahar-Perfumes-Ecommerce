import type { Route } from '@playwright/test'

type Order = { id: number; status: string; payment_status?: string; settlement_status?: string; contact_phone?: string }
const jobs: Record<string, string> = { confirmed: 'pack', delivery_failed: 'failed', packed: 'courier', dispatched: 'courier', placed: 'placed' }

const holdsCash = (o: Order) => o.settlement_status === 'pending' && ['delivered', 'returned'].includes(o.status) && o.payment_status !== 'pending'
const awaitingCash = (o: Order) => o.status === 'delivered' && o.settlement_status === 'pending' && o.payment_status === 'pending'

/** Answers a read of the order list, or of one order, the way the server does. The work queue leaves out finished orders. */
export function answerOrders(route: Route, orders: Order[], limit = 100) {
  const url = new URL(route.request().url())
  const all = orders.map(o => ({ queue: jobs[o.status] ?? (holdsCash(o) ? 'settlement' : awaitingCash(o) ? 'placed' : null), ...o }))
  const id = Number(url.pathname.split('/').at(-1))
  if (id) return route.fulfill({ json: { ok: true, data: all.find(o => o.id === id) } })
  const view = url.searchParams.get('view'), status = url.searchParams.get('status'), q = decodeURIComponent(route.request().headers()['x-order-search'] ?? '')
  const owed = all.filter(holdsCash)
  const listed = (view === 'settlement' ? owed : all).filter(o => (view !== 'queue' || o.queue) && (!status || o.status === status)
    && [String(o.id), o.contact_phone ?? ''].some(text => text.includes(q)))
  const queues: Record<string, number> = {}
  for (const { queue } of listed) if (queue) queues[queue] = (queues[queue] ?? 0) + 1
  const start = (Number(url.searchParams.get('page') ?? 1) - 1) * limit
  return route.fulfill({ json: { ok: true, data: listed.slice(start, start + limit), total: listed.length, limit, queues, settlements: owed.length } })
}
