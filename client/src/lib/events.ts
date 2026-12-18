import { getPaymentOrderItems } from './api/checkout'
import { getConsent } from './consent'
import { ga4, type Ga4Item } from './ga4'
import { metaPixel } from './metaPixel'
import { tiktok } from './tiktok'

// Claims a key once per browser. Without storage, the platforms still drop
// repeats by the order number.
export function firstTime(key: string) {
  try {
    if (localStorage.getItem(key)) return false
    localStorage.setItem(key, '1')
  } catch { /* Storage is optional in private browsing. */ }
  return true
}

type OrderItems = Awaited<ReturnType<typeof getPaymentOrderItems>>['items']

function reportPurchase(orderId: string, total: number | null | undefined, items: OrderItems) {
  const value = total ?? (items.length ? Math.round(items.reduce((sum, item) => sum + item.unit_price * item.quantity, 0) * 1000) / 1000 : undefined)
  ga4.purchase(orderId, value, items.map(item => ({
    item_id: String(item.product_id), item_name: item.name_en, price: item.unit_price, quantity: item.quantity,
    ...(item.variant_name_en ? { item_variant: item.variant_name_en } : {}),
  })))
  metaPixel.purchase(orderId, value ?? 0, items.map(item => ({ id: item.sku, quantity: item.quantity, item_price: item.unit_price })))
  tiktok.purchase(orderId, value ?? 0, items.map(item => ({ content_id: item.sku, content_name: item.name_en, price: item.unit_price, quantity: item.quantity })))
}

export const events = {
  addToCart(sku: string, item: Ga4Item & { quantity: number }) {
    ga4.addToCart(item)
    metaPixel.addToCart(item.item_name, sku, item.price, item.quantity)
    tiktok.addToCart(sku, item.price, item.quantity)
  },
  contact() {
    ga4.contact()
    metaPixel.contact()
    tiktok.contact()
  },
  // A confirmed order counts once, when the shopper has accepted tracking.
  purchase(orderId: string, sig: string) {
    if (getConsent() !== 'accepted' || !firstTime(`purchase:${orderId}`)) return
    getPaymentOrderItems(orderId, sig)
      .then(order => reportPurchase(orderId, order.total, order.items))
      .catch(() => reportPurchase(orderId, undefined, []))
  },
}
