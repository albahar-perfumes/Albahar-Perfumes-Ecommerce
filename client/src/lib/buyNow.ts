import type { CartItem } from './types'
import { getProduct, getProductVariants } from './api/products'
import { fetchApi, HttpError } from './api/core'
import { withLock } from './locks'
import { cartSnapshot } from './pricing'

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

// An open tab keeps the latest attempt even after another tab sees its receipt.
// A newly opened checkout can start another purchase after acknowledgement.
export function cashAttempt(key: string) {
  // Keep the cart revision with the ID in one write. Buy Now still stores just the ID.
  let saved: string | null = null
  // A storage event can replace saved while a request or an expiry prompt is open.
  let requested: string | null = null
  function current() {
    try { saved = localStorage.getItem(key) ?? saved } catch { /* Storage unavailable. */ }
    const id = saved?.split(':', 1)[0]
    if (id && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) return id
    saved = null
    return null
  }
  function acknowledge() {
    if (current() && saved !== requested) return false
    try { if (saved && localStorage.getItem(key) === saved) localStorage.removeItem(key) } catch { /* Storage unavailable. */ }
    saved = null
    return true
  }
  // The lock can be granted after another tab has logged in or out. Check the login again before anything is sent.
  function exclusive<T>(still: () => boolean, run: () => Promise<T>) {
    const checked = () => {
      if (!still()) throw new Error('LOGIN_CHANGED')
      return run()
    }
    return withLock(key, { ifAvailable: true }, async free => {
      if (!free) throw new Error(current() ? 'CASH_PENDING' : 'PAYMENT_BUSY')
      return checked()
    })
  }
  return {
    current, acknowledge,
    clearSubmittedCart(items: CartItem[], clearCart: (items: CartItem[]) => void, syncCart: () => void) {
      const id = requested?.split(':', 1)[0]
      const matches = (cart: CartItem[]) => requested === `${id}:${cartSnapshot(cart)}`
      if (!matches(items)) {
        // An older tab may never have rendered the cart submitted in another tab.
        try {
          if (!matches(JSON.parse(localStorage.getItem('cart') ?? '[]'))) return syncCart()
          localStorage.setItem('cart', '[]')
        } catch { return }
      }
      clearCart(items)
    },
    watch(block: () => void) {
      function changed(e: StorageEvent) {
        if (e.key !== key || !e.newValue) return
        saved = e.newValue
        block()
      }
      window.addEventListener('storage', changed)
      return () => window.removeEventListener('storage', changed)
    },
    submit<T>(cash: boolean, still: () => boolean, send: (attempt?: string) => Promise<T>, cart?: { snapshot: string; checkCart: () => boolean }) {
      return exclusive(still, async () => {
        if (current()) throw new Error('CASH_PENDING')
        if (cart && !cart.checkCart()) throw new Error('CART_CHANGED')
        if (!cash) return send()
        // A reload must be able to recover this attempt even if its response is lost.
        let id: string
        try {
          id = crypto.randomUUID()
          saved = cart ? `${id}:${cart.snapshot}` : id
          requested = saved
          localStorage.setItem(key, saved)
          if (localStorage.getItem(key) !== saved) throw new Error()
        } catch {
          saved = null
          throw new Error('CASH_STORAGE')
        }
        try { return await send(id) } catch (error) {
          // A definite refusal is safe to retry. A dropped response can hide a confirmed order.
          if (error instanceof HttpError && (error.status === 400 || error.status === 401)) acknowledge()
          throw error
        }
      })
    },
    recover(guest_email: string, phone: string, still: () => boolean, login?: RequestInit) {
      return exclusive(still, async () => {
        const cash_attempt = current()
        requested = saved
        if (!cash_attempt) return null
        return fetchApi<{ order_id: number; sig: string } | null>('/checkout/cash-attempt', {
          ...login, method: 'POST', body: JSON.stringify({ cash_attempt, guest_email, phone }),
        })
      })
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
