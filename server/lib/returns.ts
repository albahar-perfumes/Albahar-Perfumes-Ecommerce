import { z } from 'zod'
import { getDb } from '../db/index.js'
import { getSettings } from './settings.js'
import { restoreStock, type StockLine } from './inventory.js'
import { changeOrder, matchesRevision, record } from './orderState.js'

const receipt = z.object({ sealed: z.literal(true), branch: z.enum(['fahad', 'qurain', 'bneid']) })
const units = z.number().int().positive()
export const returnRequest = z.union([
  receipt.extend({ kind: z.literal('full') }).strict(),
  receipt.extend({ kind: z.literal('partial'), items: z.array(z.object({ item_id: units, quantity: units })).min(1) }).strict(),
])

export function receiveReturn(id: number, staffId: number, request: z.infer<typeof returnRequest>, revision: string | undefined) {
  const db = getDb()
  return db.transaction(() => {
    if (!matchesRevision(id, revision)) return 'STALE_ORDER'
    const order = db.prepare(`SELECT status, country, (SELECT created_at FROM order_history WHERE order_id=orders.id
      AND field='fulfilment' AND new_value='delivered' AND note IS NOT 'migration' ORDER BY id DESC LIMIT 1) AS delivered
      FROM orders WHERE id=?`).get(id) as { status: string; country: string; delivered: string | null } | undefined
    if (order?.status !== 'delivered') return 'NOT_DELIVERED'
    // A customer abroad asks for the return within the window, and the parcel can then travel for up to 30 days.
    const days = getSettings().returnDays + (order.country === 'KW' ? 0 : 30)
    if (!order.delivered || Date.now() > Date.parse(order.delivered + 'Z') + days * 86400000) return 'RETURN_WINDOW'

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
    const actor = { staffId }
    const event = request.kind === 'full'
      ? changeOrder(id, { status: 'returned' }, actor, request.branch)
      : record(id, 'fulfilment', null, 'partial_return', actor, request.branch)
    const insert = db.prepare('INSERT INTO return_items(history_id,item_id,quantity) VALUES (?,?,?)')
    for (const line of received) insert.run(event, line.item_id, line.quantity)
    restoreStock(id, received)
  }).immediate()
}
