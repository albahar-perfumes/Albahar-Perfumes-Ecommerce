import { getPaymentOrderItems, hasPendingSubmission } from './api/checkout'
import { canTrack, getConsent, readChoice, subscribeConsent } from './consent'
import { ga4, type Ga4Item } from './ga4'
import { metaPixel } from './metaPixel'
import { tiktok } from './tiktok'

type CartAddition = { sku: string; item: Ga4Item & { quantity: number } }
type Action = 'contact' | CartAddition

// After withdrawal the document policy stays locked. Keep only actions made
// under the new grant, in memory until the shopper leaves the current page.
let pending: Action[] = []
subscribeConsent(() => { pending = [] })

function sendAction(action: Action) {
  if (getConsent() !== 'accepted') return
  if (!canTrack()) {
    pending.push(action)
    return
  }
  if (action === 'contact') {
    ga4.contact()
    metaPixel.contact()
    tiktok.contact()
  } else {
    const { sku, item } = action
    ga4.addToCart(item)
    metaPixel.addToCart(item.item_name, sku, item.price, item.quantity)
    tiktok.addToCart(sku, item.price, item.quantity)
  }
}

export function resumeTracking(reviewDismissed = false) {
  if (canTrack() || getConsent() !== 'accepted' || readChoice() !== 'accepted' || hasPendingSubmission()) return
  if (pending.length || reviewDismissed) {
    history.replaceState({ ...history.state, shoppingActions: pending, reviewDismissed }, '')
  }
  location.reload()
}

export function restoreShoppingActions() {
  const actions: Action[] | undefined = history.state?.shoppingActions
  if (!actions) return
  history.replaceState({ ...history.state, shoppingActions: undefined }, '')
  if (canTrack()) actions.forEach(sendAction)
}

const reported = new Set<string>()

export function purchaseReported(orderId: string) {
  const key = `purchase:${orderId}`
  if (reported.has(key)) return true
  try { if (sessionStorage.getItem(key)) return true } catch { /* Tab storage unavailable. */ }
  try { return !!localStorage.getItem(key) } catch { return false }
}

type OrderItems = Awaited<ReturnType<typeof getPaymentOrderItems>>['items']

function reportPurchase(orderId: string, value: number, items: OrderItems) {
  ga4.purchase(orderId, value, items.map(item => ({
    item_id: String(item.product_id), item_name: item.name_en, price: item.unit_price, quantity: item.quantity,
    ...(item.variant_name_en ? { item_variant: item.variant_name_en } : {}),
  })))
  metaPixel.purchase(orderId, value, items.map(item => ({ id: item.sku, quantity: item.quantity, item_price: item.unit_price })))
  tiktok.purchase(orderId, value, items.map(item => ({ content_id: item.sku, content_name: item.name_en, price: item.unit_price, quantity: item.quantity })))
}

export const events = {
  addToCart(sku: string, item: Ga4Item & { quantity: number }) {
    sendAction({ sku, item })
  },
  contact() {
    sendAction('contact')
  },
  // A confirmed order counts once, when the shopper has accepted tracking.
  async purchase(orderId: string, sig: string) {
    const key = `purchase:${orderId}`
    if (!canTrack() || purchaseReported(orderId)) return
    const order = await getPaymentOrderItems(orderId, sig).catch(() => null)
    if (!order || String(order.order_id) !== orderId || !Number.isFinite(order.total)) return

    // Serialize simultaneous confirmations in separate tabs. A failed or interrupted
    // order lookup leaves no marker, so the next visit can retry.
    const send = () => {
      if (!canTrack() || purchaseReported(orderId)) return
      reportPurchase(orderId, order.total, order.items)
      reported.add(key)
      try { sessionStorage.setItem(key, '1') } catch { /* Tab storage unavailable. */ }
      try { localStorage.setItem(key, '1') } catch { /* Shared storage unavailable. */ }
    }
    if (navigator.locks) await navigator.locks.request(key, send).catch(send)
    else send()
  },
}
