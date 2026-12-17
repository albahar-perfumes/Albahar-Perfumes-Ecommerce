import { getDb } from '../db/index.js'
import { restoreStock } from './inventory.js'
import { changeOrder } from './orderState.js'

export function startAbandonedOrderCleanup(): void {
  const CLEANUP_INTERVAL_MS = 8 * 60_000
  const STALE_TIMEOUT_MIN = 30

  function cleanup() {
    try {
      const db = getDb()
      const stale = db.prepare(
        "SELECT id FROM orders WHERE upi_status = 'pending' AND status = 'placed' AND datetime(created_at) < datetime('now', ?) LIMIT 50"
      ).all(`-${STALE_TIMEOUT_MIN} minutes`) as { id: number }[]

      if (stale.length === 0) return

      let released = 0
      for (const row of stale) {
        try {
          const txn = db.transaction(() => {
            const updated = db.prepare("UPDATE orders SET upi_status = 'expired' WHERE id = ? AND upi_status = 'pending' AND status = 'placed'").run(row.id)
            if (updated.changes > 0) {
              changeOrder(row.id, { status: 'cancelled' }, 'system', 'expired')
              restoreStock(row.id)
              return true
            }
            return false
          })
          if (txn()) released++
        } catch {
          // skip individual failures
        }
      }

      if (released > 0) {
        console.warn(`[cleanup] Released stock for ${released} of ${stale.length} stale pending orders`)
      }
    } catch (e) {
      console.error('[cleanup] Failed:', e)
    }
  }

  setInterval(cleanup, CLEANUP_INTERVAL_MS).unref()
  cleanup()
}
