import { createContext, useContext, useCallback, useMemo, type ReactNode } from 'react'
import { useLocalStorage } from '../hooks/useLocalStorage'
import type { Product, Variant, CartItem } from '../lib/types'
import { cartKey, cartTotal, cartLines, cartSnapshot } from '../lib/pricing'
import { events } from '../lib/events'
import { fetchApi } from '../lib/api/core'

interface CartContextValue {
  items: CartItem[]
  total: number
  addItem: (product: Product, variant?: Variant, quantity?: number) => void
  updateQuantity: (productId: number, variantId: number | undefined, quantity: number) => void
  removeItem: (productId: number, variantId?: number) => void
  clearCart: (submitted: CartItem[]) => void
  refreshPrices: (signal?: AbortSignal) => Promise<boolean>
}

const CartContext = createContext<CartContextValue | null>(null)

// A checkout or price response may arrive after an edit in another tab.
// A price change alone does not change the snapshot.
function replacementCart(snapshot: string) {
  try {
    const saved = JSON.parse(localStorage.getItem('cart') ?? '[]') as CartItem[]
    if (cartSnapshot(saved) !== snapshot) return saved
  } catch { /* With storage disabled, keep using the in-memory cart. */ }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useLocalStorage<CartItem[]>('cart', [], false, { writeInitial: false })

  // Save the revision with the items in one storage write. A price refresh
  // keeps the revision, but removing and re-adding the same product changes it.
  const editCart = useCallback((edit: (cart: CartItem[]) => CartItem[]) => {
    const revision = crypto.getRandomValues(new Uint32Array(4)).join('-')
    setItems(current => edit(current).map(item => ({ ...item, revision })))
  }, [setItems])

  const addItem = useCallback(
    (product: Product, variant?: Variant, quantity = 1) => {
      if (quantity < 1) return
      const name = product.name_en
      const value = variant?.price ?? product.price ?? 0
      events.addToCart(product.sku, {
        item_id: String(product.id),
        item_name: name,
        price: value,
        quantity,
        ...(variant?.name_en ? { item_variant: variant.name_en } : {}),
      })
      editCart((prev) => {
        const key = cartKey(product.id, variant?.id)
        const existing = prev.find((i) => cartKey(i.product.id, i.variant?.id) === key)
        if (existing) {
          return prev.map((i) =>
            cartKey(i.product.id, i.variant?.id) === key
              ? { ...i, quantity: i.quantity + quantity }
              : i
          )
        }
        return [...prev, { product, variant: variant || null, quantity }]
      })
    },
    [editCart]
  )

  const updateQuantity = useCallback(
    (productId: number, variantId: number | undefined, quantity: number) => {
      if (quantity < 1) return
      const key = cartKey(productId, variantId)
      editCart((prev) =>
        prev.map((i) =>
          cartKey(i.product.id, i.variant?.id) === key ? { ...i, quantity } : i
        )
      )
    },
    [editCart]
  )

  const removeItem = useCallback(
    (productId: number, variantId?: number) => {
      const key = cartKey(productId, variantId)
      editCart((prev) => prev.filter((i) => cartKey(i.product.id, i.variant?.id) !== key))
    },
    [editCart]
  )

  const clearCart = useCallback((submitted: CartItem[]) => {
    const snapshot = cartSnapshot(submitted)
    const next = replacementCart(snapshot) ?? []
    setItems(current => cartSnapshot(current) === snapshot ? next : current)
  }, [setItems])

  const total = useMemo(() => cartTotal(items), [items])

  const refreshPrices = useCallback(async (signal?: AbortSignal) => {
    if (!items.length) return false
    const { lines } = await fetchApi<{ lines: { price: number; list_price: number | null }[] }>('/products/cart', {
      method: 'POST', body: JSON.stringify({ items: cartLines(items) }),
    }, signal)
    if (signal?.aborted) return false
    const replacement = replacementCart(cartSnapshot(items))
    if (replacement) {
      // Changing items triggers a new price check for the newer cart.
      setItems(current => current === items ? replacement : current)
      return false
    }
    const changed = items.some((item, i) => (item.variant ?? item.product).price !== lines[i].price ||
      ((item.variant ?? item.product).list_price ?? null) !== lines[i].list_price)
    if (changed) setItems(current => current !== items ? current : current.map((item, i) => {
      const { price, list_price } = lines[i]
      return item.variant ? { ...item, variant: { ...item.variant, price, list_price } }
        : { ...item, product: { ...item.product, price, list_price } }
    }))
    return changed
  }, [items, setItems])

  return (
    <CartContext.Provider
      value={{ items, total, addItem, updateQuantity, removeItem, clearCart, refreshPrices }}
    >
      {children}
    </CartContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useCart() {
  const ctx = useContext(CartContext)
  if (!ctx) throw new Error('useCart must be used within CartProvider')
  return ctx
}
