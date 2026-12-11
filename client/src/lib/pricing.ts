import type { CartItem } from './types'

export function itemPrice(item: CartItem): number {
  return item.variant?.price ?? item.product.price
}

export function cartTotal(items: CartItem[]): number {
  return items.reduce((sum, item) => sum + itemPrice(item) * item.quantity, 0)
}

export function cartKey(productId: number, variantId?: number): string {
  return variantId ? `${productId}-${variantId}` : `${productId}`
}

export function formatKWD(amount: number): string {
  if (!Number.isFinite(amount)) return '0.000 KWD'
  return `${amount.toFixed(3)} KWD`
}
