import { getDb } from '../db/index.js'
import { restoreStock } from './inventory.js'
import { changeOrder } from './orderState.js'
import { preparePaymentInquiries, reconcilePayment } from './paymentOrchestrator.js'

export function startAbandonedOrderCleanup() {
  const CLEANUP_INTERVAL_MS = 8 * 60_000
  const STALE_TIMEOUT_MIN = 30

  async function cleanup() {
    try {
      const db = getDb()
      preparePaymentInquiries()
      // Retry after 8 and 16 minutes. An outage is not evidence of nonpayment.
      const stale = db.prepare(`SELECT o.id, upi_session_id, upi_track_id, count(i.checked_at) AS attempts,
          EXISTS (SELECT 1 FROM payment_inquiries WHERE order_id=o.id AND source IN ('webhook','redirect')) AS notified
        FROM orders o LEFT JOIN payment_inquiries i ON i.order_id=o.id AND i.source='cleanup'
        WHERE payment_status='pending' AND datetime(created_at) < datetime('now', ?)
          AND (notified OR (upi_status='pending' AND status='placed'))
        GROUP BY o.id HAVING attempts < 3 AND (attempts=0 OR max(i.checked_at) + attempts * ? <= ?)
        ORDER BY notified DESC, coalesce(max(i.checked_at), 0), o.id LIMIT 50`)
        .all(`-${STALE_TIMEOUT_MIN} minutes`, CLEANUP_INTERVAL_MS, Date.now()) as {
          id: number; upi_session_id: string | null; upi_track_id: string | null; attempts: number
        }[]

      // A callback can arrive while an earlier order is awaiting its response.
      const nextTrack = db.prepare(`SELECT w.track_id, max(i.checked_at) AS checked FROM payment_inquiries w
        LEFT JOIN payment_inquiries i ON i.order_id=w.order_id AND i.track_id=w.track_id AND i.source='cleanup'
        WHERE w.order_id=? AND w.source IN ('webhook','redirect') GROUP BY w.track_id ORDER BY checked, min(w.rowid) LIMIT 1`)
      let released = 0
      for (const row of stale) {
        try {
          const hint = nextTrack.get(row.id) as { track_id: string; checked: number | null } | undefined
          if (hint || row.upi_session_id || row.upi_track_id) {
            // Prefer an unchecked callback. Fall back to the saved checkout on the last retry.
            const lastAttempt = row.attempts === 2
            const track = lastAttempt && row.upi_session_id && hint?.checked ? '' : hint?.track_id ?? ''
            const result = await reconcilePayment(row.id, track, 'cleanup', lastAttempt)
            if (result !== 'unused') continue
          }
          // A cleanup inquiry records a lookup, even when the provider never answered.
          const txn = db.transaction(() => {
            const updated = db.prepare(`UPDATE orders SET upi_status='expired' WHERE id=? AND upi_status='pending'
              AND status='placed' AND payment_status='pending' AND coalesce(upi_track_id,'')='' AND upi_result IS NULL
              AND NOT EXISTS (SELECT 1 FROM payment_inquiries WHERE order_id=orders.id AND source IN ('webhook','redirect'))`).run(row.id)
            if (updated.changes > 0) {
              changeOrder(row.id, { status: 'cancelled' }, 'system', 'expired')
              restoreStock(row.id)
              return true
            }
            return false
          })
          if (txn()) released++
        } catch (error) {
          console.error('[cleanup] Order check failed', row.id, error)
        }
      }

      // Also catch a restart during the last provider request.
      db.prepare(`INSERT INTO webhook_errors (order_id, track_id, message)
        SELECT o.id, coalesce(w.track_id,o.upi_track_id), 'Payment still unconfirmed. Review with the provider.'
        FROM orders o LEFT JOIN payment_inquiries w ON w.order_id=o.id AND w.source IN ('webhook','redirect')
        WHERE o.payment_status='pending' AND (o.status='placed' OR w.track_id IS NOT NULL)
        AND (SELECT count(*) FROM payment_inquiries WHERE order_id=o.id AND source='cleanup')>=3
        AND NOT EXISTS (SELECT 1 FROM webhook_errors WHERE order_id=o.id AND message LIKE 'Payment still unconfirmed.%')
        GROUP BY o.id`).run()

      if (released > 0) {
        console.warn(`[cleanup] Released stock for ${released} of ${stale.length} stale pending orders`)
      }
    } catch (e) {
      console.error('[cleanup] Failed:', e)
    }
  }

  setInterval(cleanup, CLEANUP_INTERVAL_MS).unref()
  return cleanup()
}
