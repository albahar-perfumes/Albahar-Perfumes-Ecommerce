import { describe, it, expect } from 'vitest'
import { itemPrice, formatKWD, cartKey } from '../lib/pricing'

const baseProduct = {
  id: 1, sku: 'T1', name_ar: '', name_en: 'Test',
  description_ar: '', description_en: '',
  price: 2500, stock: 10, images: '[]', featured: 0,
  tags: null, concentration: null, volume: null,
  category_id: null, compare_at_price: null,
  slug: 'test', origin: null,
  in_stock: true, created_at: '', updated_at: '',
  wholesale_price: null,
  meta_title_ar: null, meta_title_en: null,
  meta_description_ar: null, meta_description_en: null,
}

describe('itemPrice', () => {
  it('returns product price when no variant', () => {
    const item = { product: baseProduct, variant: null, quantity: 1 }
    expect(itemPrice(item)).toBe(2500)
  })

  it('returns variant price when variant exists', () => {
    const item = {
      product: { ...baseProduct, price: 2500 },
      variant: { id: 1, product_id: 1, name_ar: '', name_en: 'Small', price: 2000, stock: 5, sku: 'T1-S' },
      quantity: 1,
    }
    expect(itemPrice(item)).toBe(2000)
  })

  it('uses product price when variant price is null', () => {
    const item = {
      product: { ...baseProduct, price: 2500 },
      variant: { id: 1, product_id: 1, name_ar: '', name_en: 'Free', price: null, stock: 3, sku: 'T1-F' },
      quantity: 1,
    }
    expect(itemPrice(item)).toBe(2500)
  })

  it('handles zero price', () => {
    const item = { product: { ...baseProduct, price: 0 }, variant: null, quantity: 1 }
    expect(itemPrice(item)).toBe(0)
  })
})

describe('formatKWD', () => {
  it('formats positive amount', () => {
    expect(formatKWD(2500)).toBe('2500.000 KWD')
  })

  it('formats zero', () => {
    expect(formatKWD(0)).toBe('0.000 KWD')
  })

  it('formats decimal values', () => {
    expect(formatKWD(10.5)).toBe('10.500 KWD')
  })

  it('handles NaN', () => {
    expect(formatKWD(NaN)).toBe('0.000 KWD')
  })

  it('handles Infinity', () => {
    expect(formatKWD(Infinity)).toBe('0.000 KWD')
  })

  it('handles negative Infinity', () => {
    expect(formatKWD(-Infinity)).toBe('0.000 KWD')
  })
})

describe('cartKey', () => {
  it('returns product id as string when no variant', () => {
    expect(cartKey(1)).toBe('1')
  })

  it('returns compound key with variant', () => {
    expect(cartKey(1, 5)).toBe('1-5')
  })

  it('returns correct string for zero id', () => {
    expect(cartKey(0)).toBe('0')
  })
})
