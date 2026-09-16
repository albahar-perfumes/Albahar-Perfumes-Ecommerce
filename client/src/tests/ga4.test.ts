import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ga4, type Ga4Item } from '../lib/ga4'

const item: Ga4Item = { item_id: '42', item_name: 'Oud Royale', price: 12.5, quantity: 2 }

function gtagCalls() {
  const gtag = (window as unknown as { gtag?: ReturnType<typeof vi.fn> }).gtag
  return gtag ? gtag.mock.calls as unknown as Array<[string, string?, Record<string, unknown>?]> : []
}

describe('ga4', () => {
  beforeEach(() => {
    const gtag = vi.fn()
    ;(window as unknown as { gtag?: unknown }).gtag = gtag
  })

  it('emits view_item with currency, value and items array', () => {
    ga4.viewItem({ ...item, quantity: undefined })
    const [command, event, params] = gtagCalls()[0]
    expect(command).toBe('event')
    expect(event).toBe('view_item')
    expect(params?.currency).toBe('KWD')
    expect(params?.value).toBe(12.5)
    expect(params?.items).toEqual([{ item_id: '42', item_name: 'Oud Royale', price: 12.5 }])
  })

  it('emits add_to_cart with line value (price x quantity)', () => {
    ga4.addToCart(item)
    const [, event, params] = gtagCalls()[0]
    expect(event).toBe('add_to_cart')
    expect(params?.value).toBe(25)
    expect((params?.items as Ga4Item[])[0]).toMatchObject({ item_id: '42', quantity: 2 })
  })

  it('emits begin_checkout with cart value and items', () => {
    ga4.beginCheckout(30, [item])
    const [, event, params] = gtagCalls()[0]
    expect(event).toBe('begin_checkout')
    expect(params?.value).toBe(30)
    expect(params?.items).toHaveLength(1)
  })

  it('emits purchase with transaction id, value and items', () => {
    ga4.purchase('123', 30, [item])
    const [, event, params] = gtagCalls()[0]
    expect(event).toBe('purchase')
    expect(params?.transaction_id).toBe('123')
    expect(params?.currency).toBe('KWD')
    expect(params?.value).toBe(30)
    expect(params?.items).toHaveLength(1)
  })

  it('emits purchase without value when total is unavailable', () => {
    ga4.purchase('123', undefined, [])
    const [, , params] = gtagCalls()[0]
    expect(params).not.toHaveProperty('value')
    expect(params?.transaction_id).toBe('123')
  })

  it('emits sign_up and search', () => {
    ga4.signUp()
    ga4.search('oud')
    const [, event1] = gtagCalls()[0]
    const [, event2, params2] = gtagCalls()[1]
    expect(event1).toBe('sign_up')
    expect(event2).toBe('search')
    expect(params2?.search_term).toBe('oud')
  })

  it('no-ops when gtag is not loaded', () => {
    delete (window as unknown as { gtag?: unknown }).gtag
    expect(() => ga4.viewItem(item)).not.toThrow()
    expect(gtagCalls()).toHaveLength(0)
  })
})
