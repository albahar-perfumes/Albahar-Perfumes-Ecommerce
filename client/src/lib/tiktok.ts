import { getConsent } from './consent'

type Queue = unknown[][]
type Method = (...args: unknown[]) => void
declare global {
  interface Window {
    TiktokAnalyticsObject?: string
    ttq?: Queue & { track: Method; page: Method; revokeConsent: Method; grantConsent: Method }
  }
}

// Single-pixel version of TikTok's base queue. The SDK reads the per-ID
// instance, load time and options before it drains the pending commands.
export function startTikTok(loadScript: (src: string) => void) {
  const id = import.meta.env.VITE_TIKTOK_PIXEL_ID
  if (!id) return
  const src = 'https://analytics.tiktok.com/i18n/pixel/events.js'
  const queue: Queue = []
  const instance = Object.assign([] as Queue, { _u: src })
  const defer = (name: string) => (...args: unknown[]) => queue.push([name, ...args])
  window.TiktokAnalyticsObject = 'ttq'
  window.ttq = Object.assign(queue, {
    _i: { [id]: instance }, _t: { [id]: Date.now() }, _o: { [id]: {} },
    instance: () => instance,
    track: defer('track'), page: defer('page'),
    grantConsent: defer('grantConsent'), revokeConsent: defer('revokeConsent'),
  })
  window.ttq.grantConsent()
  // The pixel automatically counts subsequent URL changes in a single-page app.
  window.ttq.page()
  loadScript(`${src}?sdkid=${encodeURIComponent(id)}&lib=ttq`)
}

function track(...args: unknown[]) {
  if (getConsent() !== 'accepted') return
  try { window.ttq?.track(...args) } catch { /* Pixel blocked. */ }
}

export const tiktok = {
  addToCart: (id: string, price: number, quantity: number) => track('AddToCart', {
    contents: [{ content_id: id, content_type: 'product', price, quantity }],
    value: Math.round(price * quantity * 1000) / 1000, currency: 'KWD',
  }),
  contact: () => track('Contact'),
  // event_id lets TikTok drop a repeat of the same order.
  purchase: (orderId: string, value: number, contents: { content_id: string; content_name: string; price: number; quantity: number }[]) => track('Purchase', {
    value, currency: 'KWD', content_type: 'product',
    contents: contents.map(item => ({ ...item, content_type: 'product' })),
  }, { event_id: orderId }),
}
