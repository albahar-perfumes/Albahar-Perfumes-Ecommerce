import type { Metric } from 'web-vitals'

let started = false

// Field data from shoppers' browsers, sent the way web-vitals documents for
// GA4: value is the delta so GA4 can sum it, and metric_id groups one page view.
// Loaded on Accept so shoppers who reject never download it.
export function startVitals() {
  if (started) return
  started = true
  const report = ({ name, delta, value, id, rating, navigationURL }: Metric) => window.gtag?.('event', name, {
    value: delta, metric_id: id, metric_value: value, metric_delta: delta, metric_rating: rating,
    ...(navigationURL ? { page_location: navigationURL } : {}),
  })
  import('web-vitals').then(({ onCLS, onINP, onLCP }) => {
    onCLS(report)
    onINP(report)
    onLCP(report)
  }).catch(() => { /* Page speed reports are optional. */ })
}
