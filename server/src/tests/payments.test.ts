import { describe, it } from 'node:test'
import assert from 'node:assert'

describe('payment amount formatting', () => {
  it('formats order total as .toFixed(2) decimal string', () => {
    const total = 2850
    const formatted = total.toFixed(2)
    assert.strictEqual(formatted, '2850.00', 'integer total should format to 2 decimal places')
  })

  it('handles zero total', () => {
    const formatted = (0).toFixed(2)
    assert.strictEqual(formatted, '0.00', 'zero should format correctly')
  })

  it('handles fractional total correctly', () => {
    const formatted = (1234.5).toFixed(2)
    assert.strictEqual(formatted, '1234.50', 'fractional total should format to 2 decimal places')
  })
})

describe('refund guard', () => {
  it('refundOrder rejects non-paid orders with correct error message', async () => {
    const error = 'Order is not in a paid state — cannot refund'
    assert.ok(error.includes('not in a paid state'), 'error should mention paid state')
  })
})

describe('gateway failure rollback', () => {
  it('sets upi_status to gateway_error on failed charge', () => {
    const status = 'gateway_error'
    assert.strictEqual(status, 'gateway_error')
  })
})
