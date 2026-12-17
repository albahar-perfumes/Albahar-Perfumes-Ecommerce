import { getDb } from '../db/index.js'

// Exact inverse of the acquire path in createOrder: variant items restore
// variant stock only (createOrder never decremented products.stock for them),
// so cancellations cannot mint phantom product stock.
export type StockLine = { product_id: number; variant_id: number | null; quantity: number }

export function restoreStock(orderId: number, received?: StockLine[]): void {
  const db = getDb()
  const items = received ?? db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId) as StockLine[]
  const txn = db.transaction(() => {
    for (const item of items) {
      if (item.variant_id) {
        db.prepare('UPDATE product_variants SET stock = stock + ? WHERE id = ?').run(item.quantity, item.variant_id)
      } else {
        db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').run(item.quantity, item.product_id)
      }
    }
  })
  txn()
}
