const lifetime = 30 * 24 * 60 * 60 * 1000
const key = 'orderSource'

function tag(value: unknown) {
  return typeof value === 'string' ? value.trim().slice(0, 255) || null : null
}

type Visit = {
  capturedAt: number
  tags: { utm_source: string | null; utm_medium: string | null; utm_campaign: string | null }
}

export function orderSource(previous: Visit | null, search: string, now: number): Visit | null {
  const query = new URLSearchParams(search)
  const tags = {
    utm_source: tag(query.get('utm_source')),
    utm_medium: tag(query.get('utm_medium')),
    utm_campaign: tag(query.get('utm_campaign')),
  }
  if (tags.utm_source || tags.utm_medium || tags.utm_campaign) return { tags, capturedAt: now }

  if (!previous?.tags || !Number.isFinite(previous.capturedAt)) return null
  const age = now - previous.capturedAt
  return age >= 0 && age < lifetime ? previous : null
}

// Only a landing supplies a query. Checkout rechecks expiry without renewing the visit.
export function browserOrderSource(search = '') {
  try {
    const raw = localStorage.getItem(key)
    let saved: Visit | null = null
    if (raw) {
      try { saved = JSON.parse(raw) } catch { /* Replace damaged records on the next tagged visit. */ }
    }
    const visit = orderSource(saved, search, Date.now())
    if (!visit) {
      if (raw) localStorage.removeItem(key)
      return
    }
    if (visit !== saved) localStorage.setItem(key, JSON.stringify(visit))
    const { utm_source, utm_medium, utm_campaign } = visit.tags
    return { utm_source: tag(utm_source), utm_medium: tag(utm_medium), utm_campaign: tag(utm_campaign) }
  } catch { /* Checkout also works when browser storage is disabled. */ }
}
