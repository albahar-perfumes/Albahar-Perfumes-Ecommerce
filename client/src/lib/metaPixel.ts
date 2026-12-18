import { getConsent } from './consent'

function trackMetaEvent(event: string, params?: Record<string, unknown>, options?: { eventID: string }) {
  if (getConsent() !== 'accepted') return
  try {
    if (options) window.fbq?.('track', event, params, options)
    else window.fbq?.('track', event, params)
  } catch { /* fbq blocked or not loaded */ }
}

export const metaPixel = {
  contact: () => trackMetaEvent('Contact'),
  viewContent: (name: string, id: string, value?: number) =>
    trackMetaEvent('ViewContent', { content_name: name, content_ids: [id], content_type: 'product', ...(value ? { value, currency: 'KWD' } : {}) }),
  addToCart: (name: string, id: string, price: number, quantity: number) =>
    trackMetaEvent('AddToCart', { content_name: name, contents: [{ id, quantity, item_price: price }], content_type: 'product', value: Math.round(price * quantity * 1000) / 1000, currency: 'KWD' }),
  initiateCheckout: (value: number) =>
    trackMetaEvent('InitiateCheckout', { value, currency: 'KWD' }),
  // eventID lets Meta drop a repeat of the same order.
  purchase: (orderId: string, value: number, contents: { id: string; quantity: number; item_price: number }[]) =>
    trackMetaEvent('Purchase', { value, currency: 'KWD', content_type: 'product', content_ids: contents.map(item => item.id), contents }, { eventID: orderId }),
}
