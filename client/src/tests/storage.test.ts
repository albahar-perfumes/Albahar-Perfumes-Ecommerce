import { describe, it, expect, beforeEach, vi } from 'vitest'
import { getTokenFromStorage } from '../lib/api/core'
import { ga4, type Ga4Item } from '../lib/ga4'
import { chooseConsent } from '../lib/consent'

describe('getTokenFromStorage', () => {
  beforeEach(() => { localStorage.clear() })

  it('reads JSON-wrapped and legacy raw tokens', () => {
    localStorage.setItem('token', JSON.stringify('valid-token-123'))
    expect(getTokenFromStorage()).toBe('valid-token-123')
    localStorage.setItem('token', 'raw-string-token')
    expect(getTokenFromStorage()).toBe('raw-string-token')
  })

  it('clears a corrupted token instead of sending it', () => {
    localStorage.setItem('token', JSON.stringify('x'.repeat(2049)))
    expect(getTokenFromStorage()).toBeNull()
    expect(localStorage.getItem('token')).toBeNull()

    localStorage.setItem('token', JSON.stringify(12345))
    expect(getTokenFromStorage()).toBeNull()
    expect(localStorage.getItem('token')).toBeNull()
  })
})

describe('ga4', () => {
  const item: Ga4Item = { item_id: '42', item_name: 'Oud Royale', price: 12.5, quantity: 2 }
  let gtag: ReturnType<typeof vi.fn>

  beforeEach(() => {
    gtag = vi.fn()
    chooseConsent('accepted')
    vi.stubGlobal('window', { gtag })
  })

  it('reports the line value for add_to_cart and the order value for purchase', () => {
    ga4.addToCart(item)
    expect(gtag).toHaveBeenLastCalledWith('event', 'add_to_cart', expect.objectContaining({ currency: 'KWD', value: 25 }))

    ga4.purchase('123', 30, [item])
    expect(gtag).toHaveBeenLastCalledWith('event', 'purchase', expect.objectContaining({ transaction_id: '123', value: 30 }))

    ga4.purchase('124', undefined, [])
    expect(gtag.mock.lastCall?.[2]).not.toHaveProperty('value')
  })

  it('does nothing when the tag is blocked', () => {
    vi.stubGlobal('window', {})
    expect(() => ga4.addToCart(item)).not.toThrow()
  })
})
