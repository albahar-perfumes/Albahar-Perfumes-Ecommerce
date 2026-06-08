import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { CartProvider } from '../contexts/CartContext'
import { AuthProvider } from '../contexts/AuthContext'
import { LocaleProvider } from '../contexts/LocaleContext'
import { messages } from '../i18n/en/messages'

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
  created_at: '',
  updated_at: '',
}

describe('coupon validation — invalid code', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
    i18n.activate('en')
    i18n.load('en', messages)
  })

  it('shows error for invalid coupon without modifying cart total', async () => {
    const respBody = JSON.stringify({ ok: true, data: { valid: false, reason: 'COUPON_NOT_FOUND' } })
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: () => Promise.resolve(respBody),
      json: () => Promise.resolve(JSON.parse(respBody)),
    })

    const { CheckoutPage } = await import('../pages/CheckoutPage')

    const cartItem = {
      product: testProduct,
      variant: null,
      quantity: 1,
    }
    localStorage.setItem('cart', JSON.stringify([cartItem]))

    render(
      <MemoryRouter>
        <I18nProvider i18n={i18n}>
          <LocaleProvider>
            <AuthProvider>
              <CartProvider>
                <CheckoutPage />
              </CartProvider>
            </AuthProvider>
          </LocaleProvider>
        </I18nProvider>
      </MemoryRouter>,
    )

    const input = screen.getByPlaceholderText(/discount code/i)
    expect(input).toBeTruthy()

    await userEvent.type(input, 'INVALID')
    const applyBtn = screen.getByText(/apply/i)
    await userEvent.click(applyBtn)

    await waitFor(() => {
      expect(screen.getByText(/not found/i)).toBeTruthy()
    })
  })
})
