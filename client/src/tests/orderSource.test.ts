import { expect, it } from 'vitest'
import { orderSource } from '../lib/orderSource'

it('replaces the entire last tagged link and expires 30 days after that visit, even after a payment return', () => {
  const first = orderSource(null, '?utm_source=tiktok&utm_medium=social&utm_campaign=winter+oud', Date.UTC(2026, 0, 1))
  expect(first?.tags).toEqual({ utm_source: 'tiktok', utm_medium: 'social', utm_campaign: 'winter oud' })
  const latest = orderSource(first, '?utm_source=instagram', Date.UTC(2026, 0, 10))
  expect(latest?.tags).toEqual({ utm_source: 'instagram', utm_medium: null, utm_campaign: null })
  const returned = orderSource(latest, '?status=success&order_id=7&utm_source=%20', Date.UTC(2026, 1, 8, 23, 59, 59, 999))
  expect(returned).toEqual(latest)
  expect(orderSource(returned, '', Date.UTC(2026, 1, 9))).toBeNull()
})
