import { z } from 'zod'
import { getDb } from '../db/index.js'
import { logAdminAction } from './audit.js'
import { getSettings } from './settings.js'
import { restoreStock, type StockLine } from './inventory.js'
import { changeOrder, matchesRevision, record } from './orderState.js'

const receipt = z.object({
  sealed: z.literal(true), branch: z.enum(['fahad', 'qurain', 'bneid']),
  /** The day in Kuwait when a customer abroad asked for the return. */
  requested: z.iso.date().optional(),
})
const units = z.number().int().positive()
export const returnRequest = z.union([
  receipt.extend({ kind: z.literal('full') }).strict(),
  receipt.extend({ kind: z.literal('partial'), items: z.array(z.object({ item_id: units, quantity: units })).min(1) }).strict(),
])

export function receiveReturn(id: number, staffId: number, request: z.infer<typeof returnRequest>, revision: string | undefined) {
  const db = getDb()
  return db.transaction(() => {
    if (!matchesRevision(id, revision)) return 'STALE_ORDER'
    const order = db.prepare(`SELECT status, country, (SELECT datetime(created_at,'+3 hours') FROM order_history WHERE order_id=orders.id
      AND field='fulfilment' AND new_value='delivered' AND note IS NOT 'migration' ORDER BY id DESC LIMIT 1) AS delivered
      FROM orders WHERE id=?`).get(id) as { status: string; country: string; delivered: string | null } | undefined
    if (order?.status !== 'delivered') return 'NOT_DELIVERED'
    if (!order.delivered) return 'RETURN_WINDOW'
    // All times here are in Kuwait. A parcel from abroad can arrive late, so only the day of the request counts for it.
    const now = Date.now() + 3 * 3600000, delivered = Date.parse(order.delivered + 'Z'), end = delivered + getSettings().returnDays * 86400000
    if (order.country === 'KW') {
      if (now > end) return 'RETURN_WINDOW'
    } else {
      if (!request.requested) return 'REQUEST_DATE_REQUIRED'
      const day = (time: number) => new Date(time).toISOString().slice(0, 10)
      if (request.requested < day(delivered) || request.requested > day(Math.min(now, end))) return 'RETURN_WINDOW'
    }

    const lines = db.prepare(`SELECT id AS item_id, product_id, variant_id,
      quantity - coalesce((SELECT sum(quantity) FROM return_items WHERE item_id=oi.id),0) AS quantity
      FROM order_items oi WHERE order_id=?`).all(id) as (StockLine & { item_id: number })[]
    const remaining = lines.filter(line => line.quantity > 0)
    if (!remaining.length) return 'INVALID_RETURN'
    let received = remaining
    if (request.kind === 'partial') {
      const quantities = new Map(request.items.map(i => [i.item_id, i.quantity]))
      received = remaining.filter(i => quantities.has(i.item_id)).map(i => ({ ...i, quantity: quantities.get(i.item_id)! }))
      if (received.length !== request.items.length || remaining.some(i => (quantities.get(i.item_id) ?? 0) > i.quantity)
        || remaining.every(i => quantities.get(i.item_id) === i.quantity)) return 'INVALID_RETURN'
    }
    if (order.country !== 'KW') logAdminAction(staffId, 'record_international_return', 'order', id, { requested: request.requested })
    const actor = { staffId }
    const event = request.kind === 'full'
      ? changeOrder(id, { status: 'returned' }, actor, request.branch)
      : record(id, 'fulfilment', null, 'partial_return', actor, request.branch)
    const insert = db.prepare('INSERT INTO return_items(history_id,item_id,quantity) VALUES (?,?,?)')
    for (const line of received) insert.run(event, line.item_id, line.quantity)
    restoreStock(id, received)
  }).immediate()
}
