import type Database from 'better-sqlite3'

export function enrichOrdersWithItems(orders: Array<Record<string, unknown> & { id: number }>, db: Database.Database): Array<Record<string, unknown>> {
  const orderIds = orders.map((o) => o.id)
  const allItems = orderIds.length > 0
    ? db.prepare(`
        SELECT oi.*, p.name_ar as product_name_ar, p.name_en as product_name_en
        FROM order_items oi JOIN products p ON p.id = oi.product_id
        WHERE oi.order_id IN (${orderIds.map(() => '?').join(',')})
      `).all(...orderIds) as Array<Record<string, unknown> & { order_id: number }>
    : []

  const itemsByOrder = new Map<number, unknown[]>()
  for (const item of allItems) {
    const oid = item.order_id
    if (!itemsByOrder.has(oid)) itemsByOrder.set(oid, [])
    itemsByOrder.get(oid)!.push(item)
  }

  return orders.map((o) => ({
    ...o,
    items: itemsByOrder.get(o.id) ?? [],
  }))
}
