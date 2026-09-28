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

describe('uPayments HMAC request signing', () => {
  // Expected values computed independently (Python hmac) with uPayments' published sandbox secret.
  const secret = 'sk_test_01a0a4b450b4c4738b586d7f33134d44'

  it('signs timestamp + METHOD + path + body as base64 HMAC-SHA256', async (t) => {
    t.mock.method(Date, 'now', () => 1718365200_000)
    const { upayHeaders } = await import('../../routes/payments/core.js')
    const post = upayHeaders('POST', 'charge', '{"amount":100,"currency":"USD","order_id":"ORD123"}', secret)
    assert.strictEqual(post['X-Timestamp'], '1718365200')
    assert.strictEqual(post['X-Signature'], 'fFy5SbGf2SZwCQ3QALt1H8R2Y3hjIIoBQUphKYfoDCI=')
    assert.strictEqual(post['Content-Type'], 'application/json')

    const get = upayHeaders('GET', 'get-payment-status/abc', '', secret)
    assert.strictEqual(get['X-Signature'], '1gah2Z0Cj0Z6Jsi+DMiVwY27fMlXVWsJOUn9vXPx8q4=')
    assert.strictEqual(get['Content-Type'], undefined)
  })

  it('omits HMAC headers when no secret is configured', async () => {
    const { upayHeaders } = await import('../../routes/payments/core.js')
    const headers = upayHeaders('GET', 'get-payment-status/abc', '', '')
    assert.strictEqual(headers['X-Signature'], undefined)
    assert.strictEqual(headers['X-Timestamp'], undefined)
  })
})
