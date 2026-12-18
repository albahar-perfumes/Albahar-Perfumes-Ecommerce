import type { CartItem } from './types'

export function displayPrices({ price, list_price }: { price: number; list_price?: number | null }, quantity = 1) {
  return { current: formatKWD(price * quantity), original: list_price != null && list_price > price ? formatKWD(list_price * quantity) : null }
}

export function cartLines(items: CartItem[]) {
  return items.map(i => ({ product_id: i.product.id, variant_id: i.variant?.id, quantity: i.quantity }))
}

export function itemPrice(item: CartItem): number {
  return item.variant?.price ?? item.product.price
}

export function cartTotal(items: CartItem[]): number {
  return items.reduce((sum, item) => sum + Math.round(itemPrice(item) * 1000) * item.quantity, 0) / 1000
}

export function cartKey(productId: number, variantId?: number): string {
  return variantId ? `${productId}-${variantId}` : `${productId}`
}

export function formatKWD(amount: number): string {
  if (!Number.isFinite(amount)) return '0.000 KWD'
  return `${amount.toFixed(3)} KWD`
}
