import type Database from 'better-sqlite3'

// The one definition of "an order item with display names". Every reader of
// order items (customer history, admin views, notifications, drafts) crosses
// this interface instead of hand-writing the joins. NOTE: T is a promise, not
// a check — the SQL below is what actually ships, and its aliases are the
// contract (product_name_en, variant_name_en, ...). New callers must use those
// names; tsc cannot catch a mismatch.
export function orderItemsFor<T extends Record<string, unknown> = Record<string, unknown> & { order_id: number }>(
  db: Database.Database,
  orderIds: number[],
): T[] {
  if (orderIds.length === 0) return []
  return db.prepare(`
    SELECT oi.id, oi.order_id, oi.product_id, oi.variant_id, oi.quantity, oi.unit_price, oi.list_price, oi.size_ar, oi.size_en,
           COALESCE(oi.product_sku, p.sku) as product_sku,
           COALESCE(oi.product_name_ar, p.name_ar) as product_name_ar,
           COALESCE(oi.product_name_en, p.name_en) as product_name_en,
           p.images as product_images,
           COALESCE(oi.size_ar, pv.name_ar) as variant_name_ar,
           COALESCE(oi.size_en, pv.name_en) as variant_name_en
    FROM order_items oi JOIN products p ON p.id = oi.product_id
    LEFT JOIN product_variants pv ON pv.id = oi.variant_id
    WHERE oi.order_id IN (${orderIds.map(() => '?').join(',')})
  `).all(...orderIds) as T[]
}

export function enrichOrdersWithItems(orders: Array<Record<string, unknown> & { id: number }>, db: Database.Database): Array<Record<string, unknown>> {
  const allItems = orderItemsFor(db, orders.map((o) => o.id))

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
