// GA4 e-commerce events via the gtag queue injected in vite.config.ts.
// Mirrors metaPixel.ts: silently no-ops when the tag is absent or blocked.
// Prices are stored and reported in KWD as-is (no fils conversion), matching Meta.
// Event names and payloads follow Google's "GA4 e-commerce events" guide:
// https://support.google.com/analytics/answer/9268036
type Gtag = (command: string, eventName?: string, params?: Record<string, unknown>) => void

function track(event: string, params?: Record<string, unknown>) {
  try {
    const w = window as unknown as { gtag?: Gtag }
    if (typeof w.gtag === 'function') {
      w.gtag('event', event, params)
    }
  } catch { /* gtag blocked or not loaded */ }
}

// GA4 item schema: item_id stays stable across the funnel (product id),
// variant is folded into item_name so size differences stay visible.
export type Ga4Item = { item_id: string; item_name: string; price: number; quantity?: number; item_variant?: string }

export const ga4 = {
  viewItem: (item: Ga4Item) =>
    track('view_item', {
      currency: 'KWD',
      value: item.price,
      items: [item],
    }),
  addToCart: (item: Ga4Item) =>
    track('add_to_cart', {
      currency: 'KWD',
      value: (item.price) * (item.quantity ?? 1),
      items: [item],
    }),
  beginCheckout: (value: number, items: Ga4Item[]) =>
    track('begin_checkout', { currency: 'KWD', value, items }),
  purchase: (transactionId: string, value: number | undefined, items: Ga4Item[]) =>
    track('purchase', {
      transaction_id: transactionId,
      currency: 'KWD',
      ...(value !== undefined ? { value } : {}),
      items,
    }),
  signUp: (method = 'email') =>
    track('sign_up', { method }),
  search: (searchTerm: string) =>
    track('search', { search_term: searchTerm }),
}
