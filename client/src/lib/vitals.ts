import type { Metric } from 'web-vitals'
import { getConsent } from './consent'

let started = false

// Field data from shoppers' browsers, sent the way web-vitals documents for
// GA4: value is the delta so GA4 can sum it, and metric_id groups one page view.
export function startVitals(measurementId: string) {
  if (started) return
  started = true
  const report = ({ name, delta, value, id, navigationURL }: Metric) => {
    if (getConsent() !== 'accepted') return
    const path = navigationURL ? new URL(navigationURL, location.origin).pathname : location.pathname
    window.gtag?.('event', name, {
      value: delta, metric_id: id, metric_value: value, metric_delta: delta,
      send_to: measurementId, page_location: location.origin + path,
    })
  }
  import('web-vitals').then(({ onCLS, onINP, onLCP }) => {
    if (getConsent() !== 'accepted') return
    onCLS(report)
    onINP(report)
    onLCP(report)
  }).catch(() => { /* Page speed reports are optional. */ })
}
