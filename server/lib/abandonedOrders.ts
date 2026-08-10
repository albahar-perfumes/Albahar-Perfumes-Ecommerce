import { getDb } from '../db/index.js'
import { restoreStock } from './inventory.js'

export function startAbandonedOrderCleanup(): void {
  const CLEANUP_INTERVAL_MS = 8 * 60_000
  const STALE_TIMEOUT_MIN = 30

  function cleanup() {
    try {
      const db = getDb()
      const cutoff = new Date(Date.now() - STALE_TIMEOUT_MIN * 60 * 1000).toISOString()
      const stale = db.prepare(
        "SELECT id FROM orders WHERE upi_status = 'pending' AND status = 'pending' AND created_at < ? LIMIT 50"
      ).all(cutoff) as { id: number }[]

      if (stale.length === 0) return

      let released = 0
      for (const row of stale) {
        try {
          const txn = db.transaction(() => {
            const updated = db.prepare("UPDATE orders SET upi_status = 'expired', status = 'cancelled' WHERE id = ? AND upi_status = 'pending'").run(row.id)
            if (updated.changes > 0) {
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
