import { getDb } from '../db/index.js'

export function restoreStock(orderId: number): void {
  const db = getDb()
  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId) as Array<{
    product_id: number
    variant_id: number | null
    quantity: number
  }>
  const txn = db.transaction(() => {
    for (const item of items) {
      db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').run(item.quantity, item.product_id)
      if (item.variant_id) {
        db.prepare('UPDATE product_variants SET stock = stock + ? WHERE id = ?').run(item.quantity, item.variant_id)
      }
    }
  })
  txn()
}
