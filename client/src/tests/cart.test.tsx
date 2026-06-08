import { describe, it, expect, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { CartProvider, useCart } from '../contexts/CartContext'
import type { ReactNode } from 'react'

const testProduct = {
  id: 1,
  sku: 'TST-001',
  name_ar: 'منتج',
  name_en: 'Test Product',
  description_ar: '',
  description_en: '',
  price: 2500,
  stock: 10,
  images: '[]',
  featured: 0,
  tags: null,
  concentration: null,
  volume: null,
  category_id: null,
  compare_at_price: null,
  wholesale_price: null,
  slug: 'test-product',
  origin: null,
  created_at: '',
  updated_at: '',
}

const testProduct2 = {
  ...testProduct,
  id: 2,
  sku: 'TST-002',
  name_en: 'Test Product 2',
  price: 1000,
  stock: 5,
}

const testVariant = {
  id: 1,
  product_id: 1,
  name_ar: 'صغير',
  name_en: 'Small',
  price: 2000,
  stock: 3,
  sku: 'TST-001-S',
}

function wrapper({ children }: { children: ReactNode }) {
  return <CartProvider>{children}</CartProvider>
}

describe('CartContext', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('starts with an empty cart', () => {
    const { result } = renderHook(() => useCart(), { wrapper })
    expect(result.current.items).toEqual([])
    expect(result.current.total).toBe(0)
  })

  it('adds an item to the cart', () => {
    const { result } = renderHook(() => useCart(), { wrapper })
    act(() => { result.current.addItem(testProduct) })
    expect(result.current.items).toHaveLength(1)
    expect(result.current.items[0].product.id).toBe(1)
    expect(result.current.items[0].quantity).toBe(1)
  })

  it('increments quantity for duplicate items', () => {
    const { result } = renderHook(() => useCart(), { wrapper })
    act(() => { result.current.addItem(testProduct) })
    act(() => { result.current.addItem(testProduct, undefined, 2) })
    expect(result.current.items).toHaveLength(1)
    expect(result.current.items[0].quantity).toBe(3)
  })

  it('rejects adding beyond available stock', () => {
    const { result } = renderHook(() => useCart(), { wrapper })
    act(() => { result.current.addItem(testProduct, undefined, 8) })
    act(() => { result.current.addItem(testProduct, undefined, 5) })
    expect(result.current.items[0].quantity).toBe(8)
  })

  it('handles variant stock limits', () => {
    const { result } = renderHook(() => useCart(), { wrapper })
    act(() => { result.current.addItem(testProduct, testVariant, 3) })
    act(() => { result.current.addItem(testProduct, testVariant, 1) })
    expect(result.current.items[0].quantity).toBe(3)
  })

  it('clears the cart', () => {
    const { result } = renderHook(() => useCart(), { wrapper })
    act(() => { result.current.addItem(testProduct) })
    act(() => { result.current.addItem(testProduct2) })
    expect(result.current.items).toHaveLength(2)
    act(() => { result.current.clearCart() })
    expect(result.current.items).toEqual([])
  })

  it('removes a specific item', () => {
    const { result } = renderHook(() => useCart(), { wrapper })
    act(() => { result.current.addItem(testProduct) })
    act(() => { result.current.addItem(testProduct2) })
    act(() => { result.current.removeItem(1) })
    expect(result.current.items).toHaveLength(1)
    expect(result.current.items[0].product.id).toBe(2)
  })

  it('updates item quantity', () => {
    const { result } = renderHook(() => useCart(), { wrapper })
    act(() => { result.current.addItem(testProduct) })
    act(() => { result.current.updateQuantity(1, undefined, 5) })
    expect(result.current.items[0].quantity).toBe(5)
  })

  it('calculates total correctly', () => {
    const { result } = renderHook(() => useCart(), { wrapper })
    act(() => { result.current.addItem(testProduct, undefined, 2) })
    act(() => { result.current.addItem(testProduct2, undefined, 3) })
    const expectedTotal = 2500 * 2 + 1000 * 3
    expect(result.current.total).toBe(expectedTotal)
  })

  it('calculates total with variant pricing', () => {
    const { result } = renderHook(() => useCart(), { wrapper })
    act(() => { result.current.addItem(testProduct, testVariant, 2) })
    const expectedTotal = 2000 * 2
    expect(result.current.total).toBe(expectedTotal)
  })

  it('persists cart to localStorage', () => {
    const { result } = renderHook(() => useCart(), { wrapper })
    act(() => { result.current.addItem(testProduct) })
    const stored = JSON.parse(localStorage.getItem('cart') || '[]')
    expect(stored).toHaveLength(1)
    expect(stored[0].product.id).toBe(1)
  })
})
