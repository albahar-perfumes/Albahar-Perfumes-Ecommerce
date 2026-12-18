import { createContext, useContext, useCallback, useMemo, type ReactNode } from 'react'
import { useLocalStorage } from '../hooks/useLocalStorage'
import type { Product, Variant, CartItem } from '../lib/types'
import { cartKey, cartTotal, cartLines } from '../lib/pricing'
import { metaPixel } from '../lib/metaPixel'
import { ga4 } from '../lib/ga4'
import { fetchApi } from '../lib/api/core'

interface CartContextValue {
  items: CartItem[]
  total: number
  addItem: (product: Product, variant?: Variant, quantity?: number) => void
  updateQuantity: (productId: number, variantId: number | undefined, quantity: number) => void
  removeItem: (productId: number, variantId?: number) => void
  clearCart: (submitted?: CartItem[]) => void
  refreshPrices: (signal?: AbortSignal) => Promise<boolean>
}

const CartContext = createContext<CartContextValue | null>(null)

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useLocalStorage<CartItem[]>('cart', [])

  const addItem = useCallback(
    (product: Product, variant?: Variant, quantity = 1) => {
      if (quantity < 1) return
      const name = product.name_en
      const value = variant?.price ?? product.price ?? 0
      metaPixel.addToCart(name, product.sku, value, quantity)
      ga4.addToCart({
        item_id: String(product.id),
        item_name: name,
        price: value,
        quantity,
        ...(variant?.name_en ? { item_variant: variant.name_en } : {}),
      })
      setItems((prev) => {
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
    [setItems]
  )

  const updateQuantity = useCallback(
    (productId: number, variantId: number | undefined, quantity: number) => {
      if (quantity < 1) return
      const key = cartKey(productId, variantId)
      setItems((prev) =>
        prev.map((i) =>
          cartKey(i.product.id, i.variant?.id) === key ? { ...i, quantity } : i
        )
      )
    },
    [setItems]
  )

  const removeItem = useCallback(
    (productId: number, variantId?: number) => {
      const key = cartKey(productId, variantId)
      setItems((prev) => prev.filter((i) => cartKey(i.product.id, i.variant?.id) !== key))
    },
    [setItems]
  )

  const clearCart = useCallback((submitted?: CartItem[]) => {
    // Every cart edit replaces the array. A late checkout must not clear a newer cart.
    setItems(current => submitted && current !== submitted ? current : [])
  }, [setItems])

  const total = useMemo(() => cartTotal(items), [items])

  const refreshPrices = useCallback(async (signal?: AbortSignal) => {
    if (!items.length) return false
    const { lines } = await fetchApi<{ lines: { price: number; list_price: number | null }[] }>('/products/cart', {
      method: 'POST', body: JSON.stringify({ items: cartLines(items) }),
    }, signal)
    if (signal?.aborted) return false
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
