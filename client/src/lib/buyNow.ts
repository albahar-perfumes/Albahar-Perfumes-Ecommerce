import type { CartItem } from './types'
import { getProduct, getProductVariants } from './api/products'
import { fetchApi, HttpError } from './api/core'
import { withLock } from './locks'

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

// An open tab keeps the ID it observed even after another tab sees its receipt.
// A newly opened checkout can start another purchase after acknowledgement.
export function cashAttempt(key: string) {
  let id: string | null = null
  function current() {
    try { id ??= localStorage.getItem(key) } catch { /* Storage unavailable. */ }
    if (id && !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) id = null
    return id
  }
  function acknowledge() {
    try { if (id && localStorage.getItem(key) === id) localStorage.removeItem(key) } catch { /* Storage unavailable. */ }
    id = null
  }
  // The lock can be granted after another tab has logged in or out. Check the login again before anything is sent.
  function exclusive<T>(still: () => boolean, run: () => Promise<T>) {
    const checked = () => {
      if (!still()) throw new Error('LOGIN_CHANGED')
      return run()
    }
    return withLock(key, { ifAvailable: true }, async free => {
      if (!free) {
        current()
        throw new Error('CASH_PENDING')
      }
      return checked()
    })
  }
  return {
    current, acknowledge,
    watch(block: () => void) {
      function changed(e: StorageEvent) {
        if (e.key !== key || !e.newValue) return
        id ??= e.newValue
        block()
      }
      window.addEventListener('storage', changed)
      return () => window.removeEventListener('storage', changed)
    },
    submit<T>(cash: boolean, still: () => boolean, send: (attempt?: string) => Promise<T>) {
      return exclusive(still, async () => {
        if (current()) throw new Error('CASH_PENDING')
        if (!cash) return send()
        // A reload must be able to recover this attempt even if its response is lost.
        try {
          id = crypto.randomUUID()
          localStorage.setItem(key, id)
          if (localStorage.getItem(key) !== id) throw new Error()
        } catch {
          id = null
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
