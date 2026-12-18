import { describe, it, expect } from 'vitest'
import { cartTotal, formatKWD, itemPrice, displayPrices } from '../lib/pricing'
import { formatAddress } from '../lib/formatAddress'
import { parseImages } from '../lib/parseImages'
import type { CartItem, Product, Variant } from '../lib/types'

const product: Product = {
  id: 1, sku: 'T1', name_ar: '', name_en: 'Test',
  description_ar: '', description_en: '',
  price: 2500, stock: 10, images: '[]', featured: 0,
  tags: null, concentration: null, volume: null,
  category_id: null, list_price: null,
  slug: 'test', origin: null,
  wholesale_price: null,
  meta_title_ar: null, meta_title_en: null,
  meta_description_ar: null, meta_description_en: null,
}
const variant = (price: number | null): Variant => ({ id: 1, product_id: 1, name_ar: '', name_en: 'Small', price, stock: 5, sku: 'T1-S' })
const line = (v: Variant | null, quantity = 1): CartItem => ({ product, variant: v, quantity })

describe('cart pricing', () => {
  it('strikes through only a higher original price and multiplies both amounts for checkout', () => {
    expect(displayPrices({ price: 9, list_price: 12 }, 2)).toEqual({ current: '18.000 KWD', original: '24.000 KWD' })
    expect(displayPrices({ price: 9, list_price: 9 }).original).toBeNull()
    expect(displayPrices({ price: 9 }).original).toBeNull()
  })
  it('bills the variant price, falling back to the product price when the variant has none', () => {
    expect(itemPrice(line(variant(2000)))).toBe(2000)
    expect(itemPrice(line(variant(null)))).toBe(2500)
    expect(itemPrice(line(null))).toBe(2500)
  })

  it('totals each line as unit price times quantity', () => {
    expect(cartTotal([line(variant(2000), 2), line(null, 3)])).toBe(2000 * 2 + 2500 * 3)
  })

  it('formats KWD with three decimals and never shows NaN', () => {
    expect(formatKWD(10.5)).toBe('10.500 KWD')
    for (const bad of [NaN, Infinity, -Infinity]) expect(formatKWD(bad)).toBe('0.000 KWD')
  })
})

describe('display helpers', () => {
  it('formats an address with localized block and building labels', () => {
    expect(formatAddress({ street: 'Jaber Al-Mubarak St', city: 'Kuwait City', area: 'Sharq', block: '2', building: 'Silk Tower' }))
      .toBe('Jaber Al-Mubarak St, Kuwait City, Sharq, Blk 2, Bldg Silk Tower')
    expect(formatAddress({ street: 'Street 1', area: null, block: '5', building: '10' }, 'قطعة', 'مبنى'))
      .toBe('Street 1, قطعة 5, مبنى 10')
  })

  it('reads product images stored as a JSON array or a comma-separated list', () => {
    expect(parseImages('["img1.webp","img2.webp"]')).toEqual(['img1.webp', 'img2.webp'])
    expect(parseImages('img1.webp, img2.webp,,')).toEqual(['img1.webp', 'img2.webp'])
    expect(parseImages('')).toEqual([])
    expect(parseImages(null)).toEqual([])
  })
})
