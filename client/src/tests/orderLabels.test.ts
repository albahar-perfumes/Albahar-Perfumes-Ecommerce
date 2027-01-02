import { i18n } from '@lingui/core'
import { expect, it } from 'vitest'
import { messages } from '../i18n/en/messages'
import { paymentLabel } from '../lib/orderLabels'

it('shows no payment due only for unpaid cancellations and full returns', () => {
  i18n.load('en', messages)
  i18n.activate('en')
  const cancelled = { status: 'cancelled', payment_method: 'online', payment_status: 'pending' } as const
  const returned = { status: 'returned', payment_method: 'cash_on_delivery', payment_status: 'pending' } as const

  expect(paymentLabel(cancelled, 'history')).toBe('No payment due')
  expect(paymentLabel(returned)).toBe('No payment due')
  expect(paymentLabel({ ...returned, status: 'delivered' })).toBe('Cash pending')
  expect(paymentLabel({ ...cancelled, status: 'confirmed' })).toBe('Online pending')
  expect(paymentLabel({ ...cancelled, status: 'confirmed' }, 'history')).toBe('Awaiting online payment')
  expect(paymentLabel({ ...cancelled, payment_status: 'paid' })).toBe('Paid online')
  expect(paymentLabel({ ...returned, payment_status: 'refunded' })).toBe('Refunded')
})
