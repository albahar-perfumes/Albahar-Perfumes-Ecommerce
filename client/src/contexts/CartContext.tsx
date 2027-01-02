import { createContext, useContext, useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Product, Variant, CartItem } from '../lib/types'
import { cartKey, cartTotal, cartLines, cartSnapshot } from '../lib/pricing'
import { events } from '../lib/events'
import { fetchApi } from '../lib/api/core'
import type { CartPrice } from '../lib/api/checkout'

interface CartContextValue {
  items: CartItem[]
  total: number
  addItem: (product: Product, variant?: Variant, quantity?: number) => boolean
  updateQuantity: (productId: number, variantId: number | undefined, step: -1 | 1) => void
  removeItem: (productId: number, variantId?: number) => void
  clearCart: (submitted: CartItem[]) => void
  checkoutGuard: () => () => boolean
  syncCart: () => void
  refreshPrices: (signal?: AbortSignal) => Promise<boolean>
}

const CartContext = createContext<CartContextValue | null>(null)

function readCart(): CartItem[] | undefined {
  try {
    return JSON.parse(localStorage.getItem('cart') ?? '[]')
  } catch { /* With storage disabled, keep using the in-memory cart. */ }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState(() => readCart() ?? [])
  const saved = useRef(items)
  // Save the edit before useCartPrices checks storage for another tab's changes.
  useLayoutEffect(() => {
    if (saved.current === items) return // Mounting a tab isn't an edit.
    try {
      localStorage.setItem('cart', JSON.stringify(items))
      saved.current = items
    } catch {
      // After a quota error, ignore the old cart until another tab changes it.
      saved.current = readCart() ?? saved.current
    }
  }, [items])

  const replacementCart = useCallback(() => {
    const latest = readCart()
    // A price change alone does not change the snapshot.
    if (latest && cartSnapshot(latest) !== cartSnapshot(saved.current)) return latest
  }, [])

  // Save the revision with the items in one storage write. A price refresh
  // keeps the revision, but removing and re-adding the same product changes it.
  const editCart = useCallback((edit: (cart: CartItem[]) => CartItem[], base = replacementCart() ?? items) => {
    const revision = crypto.getRandomValues(new Uint32Array(4)).join('-')
    setItems(current => {
      const cart = current === items ? base : current
      const next = edit(cart)
      // A stale click can find a removed line or a limit. Keep the saved checkout revision.
      return next === cart ? cart : next.map(item => ({ ...item, revision }))
    })
  }, [items, replacementCart])

  const addItem = useCallback(
    (product: Product, variant?: Variant, quantity = 1) => {
      if (quantity < 1) return false
      const base = replacementCart() ?? items
      const key = cartKey(product.id, variant?.id)
      const line = base.find(i => cartKey(i.product.id, i.variant?.id) === key)
      const stock = variant?.stock ?? product.available_quantity ?? line?.product.available_quantity
      if (stock != null && (line?.quantity ?? 0) + quantity > stock) {
        setItems(current => current === items ? base : current)
        return false
      }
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
        const existing = prev === base ? line : prev.find(i => cartKey(i.product.id, i.variant?.id) === key)
        if (!existing) return [...prev, { product, variant: variant ?? null, quantity }]
        // A detail page can supply stock missing from a catalog row. Keep its refreshed prices.
        return prev.map(i => i === existing ? {
          ...i, quantity: i.quantity + quantity,
          product: product.available_quantity == null ? i.product : { ...i.product, available_quantity: product.available_quantity },
          variant: i.variant && variant ? { ...i.variant, stock: variant.stock } : i.variant,
        } : i)
      }, base)
      return true
    },
    [editCart, items, replacementCart]
  )

  const updateQuantity = useCallback(
    (productId: number, variantId: number | undefined, step: -1 | 1) => {
      const key = cartKey(productId, variantId)
      editCart(cart => {
        const line = cart.find(i => cartKey(i.product.id, i.variant?.id) === key)
        if (!line) return cart
        const stock = line.variant?.stock ?? line.product.available_quantity
        const quantity = line.quantity + step
        if (quantity < 1 || (step > 0 && stock != null && quantity > stock)) return cart
        return cart.map(i => i === line ? { ...i, quantity } : i)
      })
    },
    [editCart]
  )

  const removeItem = useCallback(
    (productId: number, variantId?: number) => {
      const key = cartKey(productId, variantId)
      editCart(cart => {
        const next = cart.filter(i => cartKey(i.product.id, i.variant?.id) !== key)
        return next.length === cart.length ? cart : next
      })
    },
    [editCart]
  )

  const clearCart = useCallback((submitted: CartItem[]) => {
    const snapshot = cartSnapshot(submitted)
    const next = replacementCart() ?? []
    setItems(current => cartSnapshot(current) === snapshot ? next : current)
  }, [replacementCart])

  const total = useMemo(() => cartTotal(items), [items])

  // Return true when another tab replaced the cart. Its receipt or edit invalidates the current quote.
  const syncCart = useCallback(() => {
    const replacement = replacementCart()
    if (!replacement) return false
    saved.current = replacement
    setItems(current => current === items ? replacement : current)
    return true
  }, [items, replacementCart])

  // Edit cart can load a newer revision in this tab while payment waits for its lock.
  function checkoutGuard() {
    const baseline = cartSnapshot(saved.current)
    return () => baseline === cartSnapshot(saved.current) && !syncCart()
  }

  const refreshPrices = useCallback(async (signal?: AbortSignal) => {
    // Retry must pick up a repaired cart even when the old selection can no longer be quoted.
    if (!items.length || syncCart()) return false
    const { lines } = await fetchApi<{ lines: CartPrice[] }>('/products/cart', {
      method: 'POST', body: JSON.stringify({ items: cartLines(items) }),
    }, signal)
    if (signal?.aborted || syncCart()) return false
    let needsReview = false
    const updated = items.map((item, i) => {
      const { price, list_price, size_en, size_ar, product_name_en, product_name_ar, product_sku, available_quantity } = lines[i]
      const { variant, product } = item
      const name_en = product_name_en ?? product.name_en
      const name_ar = product_name_ar ?? product.name_ar
      const sku = product_sku ?? product.sku
      const sameProduct = name_en === product.name_en && name_ar === product.name_ar && sku === product.sku
      const unit = variant ?? product
      const samePrice = unit.price === price && (unit.list_price ?? null) === list_price
      if (variant) {
        const en = size_en ?? variant.name_en
        const ar = size_ar ?? variant.name_ar
        const stock = available_quantity ?? variant.stock
        if (!sameProduct || !samePrice || en !== variant.name_en || ar !== variant.name_ar) needsReview = true
        else if (stock === variant.stock) return item
        return { ...item, product: { ...product, name_en, name_ar, sku }, variant: { ...variant, price, list_price, name_en: en, name_ar: ar, stock } }
      }
      const volume = size_en ?? product.volume ?? ''
      const stock = available_quantity ?? product.available_quantity
      if (!sameProduct || !samePrice || volume !== (product.volume ?? '')) needsReview = true
      else if (stock === product.available_quantity) return item
      return { ...item, product: { ...product, name_en, name_ar, sku, price, list_price, volume: volume || null, available_quantity: stock } }
    })
    const changed = updated.some((item, i) => item !== items[i])
    if (changed) setItems(current => current === items ? updated : current)
    return needsReview
  }, [items, syncCart])

  return (
    <CartContext.Provider
      value={{ items, total, addItem, updateQuantity, removeItem, clearCart, checkoutGuard, syncCart, refreshPrices }}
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
