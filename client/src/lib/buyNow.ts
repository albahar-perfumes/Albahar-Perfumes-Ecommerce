import type { CartItem } from './types'
import { getProduct, getProductVariants } from './api/products'

export function positiveInt(value: string | null) {
  return value && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : undefined
}

export function buyNowUrl(id: number, quantity: number, variantId?: number) {
  return `/checkout?buy=${id}&quantity=${quantity}${variantId ? `&variant=${variantId}` : ''}`
}

export function buyNowSelection(params: URLSearchParams) {
  const id = positiveInt(params.get('buy'))
  const quantity = positiveInt(params.get('quantity'))
  const variantId = positiveInt(params.get('variant'))
  if (!id || !quantity || (params.has('variant') && !variantId) ||
    ['buy', 'quantity', 'variant'].some(key => params.getAll(key).length > 1)) return null
  return { id, quantity, variantId, url: buyNowUrl(id, quantity, variantId) }
}

export type Selection = NonNullable<ReturnType<typeof buyNowSelection>>

// The ID is shared by matching tabs. Only the originating document keeps the
// signed confirmation. A retry after a lost response reuses the same ID.
export function cashAttempt(key: string) {
  let id: string | null = null
  try { id = localStorage.getItem(key) } catch { /* In-memory checkout. */ }
  return {
    async submit<T>(send: (id: string) => Promise<T>) {
      const submit = async () => {
        try { id ??= localStorage.getItem(key) } catch { /* Storage unavailable. */ }
        id ??= crypto.randomUUID()
        try { localStorage.setItem(key, id) } catch { /* Keep the ID for this form. */ }
        return send(id)
      }
      return navigator.locks ? navigator.locks.request(key, { ifAvailable: true }, lock => {
        if (!lock) throw new Error('CASH_PENDING')
        return submit()
      }) : submit()
    },
    acknowledge() {
      try { if (id && localStorage.getItem(key) === id) localStorage.removeItem(key) } catch { /* Storage unavailable. */ }
    },
  }
}

// Reopen exactly the requested size on reload or payment retry. Never substitute
// another size, reduce the requested quantity or fall back to the saved cart.
export async function loadSelection({ id, quantity, variantId }: Selection, signal?: AbortSignal): Promise<CartItem | null> {
  const [product, sizes] = await Promise.all([getProduct(id, signal), getProductVariants(id, signal)])
  const variant = sizes.find(size => size.id === variantId) ?? null
  if (product.id !== id || !product.in_stock || (variantId ? !variant || variant.product_id !== id : product.has_variants || sizes.length)) return null
  const stock = variant?.stock ?? product.available_quantity
  if (stock != null && stock < quantity) return null
  return { product, variant, quantity }
}
