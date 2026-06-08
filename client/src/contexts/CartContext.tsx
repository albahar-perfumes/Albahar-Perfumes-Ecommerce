import { createContext, useContext, useCallback, useMemo, type ReactNode } from 'react'
import { useLocalStorage } from '../hooks/useLocalStorage'
import type { Product, Variant, CartItem } from '../lib/types'
import { cartKey, itemPrice } from '../lib/pricing'

interface CartContextValue {
  items: CartItem[]
  total: number
  addItem: (product: Product, variant?: Variant, quantity?: number) => void
  updateQuantity: (productId: number, variantId: number | undefined, quantity: number) => void
  removeItem: (productId: number, variantId?: number) => void
  clearCart: () => void
}

const CartContext = createContext<CartContextValue | null>(null)

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useLocalStorage<CartItem[]>('cart', [])

  const addItem = useCallback(
    (product: Product, variant?: Variant, quantity = 1) => {
      if (quantity < 1) return
      const available = variant ? variant.stock : product.stock
      setItems((prev) => {
        const key = cartKey(product.id, variant?.id)
        const existing = prev.find((i) => cartKey(i.product.id, i.variant?.id) === key)
        const nextQty = (existing?.quantity ?? 0) + quantity
        if (nextQty > available) return prev
        if (existing) {
          return prev.map((i) =>
            cartKey(i.product.id, i.variant?.id) === key
              ? { ...i, quantity: nextQty }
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

  const clearCart = useCallback(() => {
    setItems([])
  }, [setItems])

  const total = useMemo(
    () => items.reduce((sum, item) => sum + itemPrice(item) * item.quantity, 0),
    [items]
  )

  return (
    <CartContext.Provider
      value={{ items, total, addItem, updateQuantity, removeItem, clearCart }}
    >
      {children}
    </CartContext.Provider>
  )
}

export function useCart() {
  const ctx = useContext(CartContext)
  if (!ctx) throw new Error('useCart must be used within CartProvider')
  return ctx
}
