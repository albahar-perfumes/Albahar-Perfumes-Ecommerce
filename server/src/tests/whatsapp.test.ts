import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert'
import { buildOrderNotification, sendWhatsAppNotification } from '../../lib/whatsapp.js'

const originalFetch = globalThis.fetch

const KAPSO_ENV = ['KAPSO_API_KEY', 'KAPSO_PHONE_NUMBER_ID', 'KAPSO_TEMPLATE_NAME', 'KAPSO_ORDER_TEMPLATE_NAME', 'WHATSAPP_NOTIFY_NUMBER']

const sent = () => Response.json({ messaging_product: 'whatsapp', messages: [{ id: 'wamid.test' }] })
const windowClosed = () => Response.json(
  { error: { message: 'Cannot send non-template messages outside the 24-hour window.', type: 'MessageError', code: 131047 } },
  { status: 422 },
)

interface SentRequest {
  url: string
  headers: Headers
  body: {
    to: string
    type: string
    text?: { body: string }
    template?: { name: string; language: { code: string }; components: { parameters: { text: string }[] }[] }
  }
}

// Replaces fetch with a stub answering from `responses` in order (the last
// one repeats) and returns the requests it captured.
function stubKapso(...responses: (() => Response)[]): SentRequest[] {
  const requests: SentRequest[] = []
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    requests.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) })
    return (responses[requests.length - 1] ?? responses[responses.length - 1])()
  }) as typeof fetch
  return requests
}

beforeEach(() => {
  globalThis.fetch = originalFetch
  for (const key of KAPSO_ENV) delete process.env[key]
  process.env.KAPSO_API_KEY = 'test-api-key'
  process.env.KAPSO_PHONE_NUMBER_ID = '647015955153740'
  process.env.WHATSAPP_NOTIFY_NUMBER = '+965 1234 5678'
})

describe('buildOrderNotification', () => {
  it('formats order with all details', () => {
    const { text } = buildOrderNotification(
      { id: 42, total: 35.5 },
      { name_en: 'Ahmed', email: 'a@test.com' },
      [{ name_en: 'Oud Oil', quantity: 2, unit_price: 15 }, { name_en: 'Incense', quantity: 1, unit_price: 5.5 }],
      'Salmiya, Block 10, Street 5',
      '🚚 تم إرسال الطلب للتوصيل\nكود التوصيل: A1B2',
    )
    assert.ok(text.includes('#42'), 'should include order number')
    assert.ok(text.includes('Ahmed'), 'should include customer name')
    assert.ok(text.includes('a@test.com'), 'should include email')
    assert.ok(text.includes('35.50 KWD'), 'should include formatted total')
    assert.ok(text.includes('Oud Oil × 2'), 'should include item with quantity')
    assert.ok(text.includes('Incense'), 'should include second item')
    assert.ok(text.includes('15.00'), 'should include unit price')
    assert.ok(text.includes('Salmiya'), 'should include shipping address')
    assert.ok(text.endsWith('\n\n🚚 تم إرسال الطلب للتوصيل\nكود التوصيل: A1B2'), 'should end with the delivery block')
  })

  it('handles missing user gracefully', () => {
    const { text } = buildOrderNotification({ id: 1, total: 10 }, undefined, [])
    assert.ok(text.includes('غير معروف'), 'should show unknown for missing user')
    assert.ok(text.includes('غير محدد'), 'should show unspecified for missing address')
    assert.ok(text.includes('#1'), 'should include order number')
    assert.ok(text.includes('10.00'), 'should include total')
  })

  it('handles empty items list', () => {
    const { text } = buildOrderNotification({ id: 7, total: 0 }, { name_en: 'Guest', email: 'g@t.com' }, [])
    assert.ok(text.includes('(بدون منتجات)'), 'should show empty items placeholder')
    assert.ok(text.includes('#7'), 'should include order number')
  })

  it('always includes Arabic intro line', () => {
    const { text } = buildOrderNotification({ id: 1, total: 0 }, { name_en: 'X', email: 'x@y' }, [])
    assert.ok(text.startsWith('🛍️ طلب جديد'), 'should start with Arabic order intro')
  })

  it('fills the order template variables in template order, each on one line', () => {
    const { templateParams } = buildOrderNotification(
      { id: 42, total: 35.5 },
      { name_en: 'Ahmed', email: 'a@test.com' },
      [{ name_en: 'Oud Oil', quantity: 2, unit_price: 15 }, { name_en: 'Incense', quantity: 1, unit_price: 5.5 }],
      'Salmiya, Block 10',
      '🚚 تم إرسال الطلب للتوصيل\nكود التوصيل: A1B2',
    )
    assert.deepStrictEqual(templateParams, [
      '42',
      '35.50',
      'Ahmed (a@test.com)',
      'Oud Oil × 2 (15.00 KWD), Incense × 1 (5.50 KWD)',
      'Salmiya, Block 10',
      '🚚 تم إرسال الطلب للتوصيل | كود التوصيل: A1B2',
    ])
  })

  it('fills every order template variable even when details are missing', () => {
    const { templateParams } = buildOrderNotification({ id: 1, total: 10 }, undefined, [])
    assert.ok(templateParams.every((param) => param.length > 0), 'Meta rejects empty template variables')
  })

  it('trims a long product list so the template stays under Meta\'s body limit', () => {
    const items = Array.from({ length: 60 }, (_, i) => ({ name_en: `Perfume number ${i}`, quantity: 1, unit_price: 10 }))
    const { templateParams } = buildOrderNotification({ id: 1, total: 600 }, { name_en: 'A', email: 'a@b' }, items, 'Salmiya')
    assert.ok(templateParams.join('').length <= 900)
  })
})

describe('sendWhatsAppNotification — Kapso request', () => {
  it('posts free-form text to the business number with the API key', async () => {
    const requests = stubKapso(sent)

    await sendWhatsAppNotification('Line 1\nLine 2')

    assert.strictEqual(requests.length, 1)
    assert.strictEqual(requests[0].url, 'https://api.kapso.ai/meta/whatsapp/v24.0/647015955153740/messages')
    assert.strictEqual(requests[0].headers.get('X-API-Key'), 'test-api-key')
    assert.strictEqual(requests[0].body.to, '96512345678', 'should strip + and spaces from the owner number')
    assert.strictEqual(requests[0].body.type, 'text')
    assert.strictEqual(requests[0].body.text?.body, 'Line 1\nLine 2')
  })

  it('sends to every number in a comma-separated list', async () => {
    process.env.WHATSAPP_NOTIFY_NUMBER = '+965 1234 5678, 96587654321'
    const requests = stubKapso(sent)

    await sendWhatsAppNotification('test')

    assert.deepStrictEqual(requests.map((r) => r.body.to), ['96512345678', '96587654321'])
  })

  it('falls back to the template only for the number whose window is closed', async () => {
    process.env.WHATSAPP_NOTIFY_NUMBER = '96512345678,96587654321'
    process.env.KAPSO_TEMPLATE_NAME = 'owner_alert'
    const requests = stubKapso(sent, windowClosed, sent)

    await sendWhatsAppNotification('test')

    assert.deepStrictEqual(
      requests.map((r) => [r.body.to, r.body.type]),
      [['96512345678', 'text'], ['96587654321', 'text'], ['96587654321', 'template']],
    )
  })

  it('truncates message to 4000 characters', async () => {
    const requests = stubKapso(sent)

    await sendWhatsAppNotification('A'.repeat(5000))

    assert.strictEqual(requests[0].body.text?.body.length, 4000)
  })

  it('skips the request when Kapso is not configured', async () => {
    delete process.env.KAPSO_API_KEY
    const requests = stubKapso(sent)

    await sendWhatsAppNotification('should not be sent')

    assert.strictEqual(requests.length, 0)
  })
})

describe('sendWhatsAppNotification — closed 24-hour window', () => {
  it('falls back to the template with the message on one line', async () => {
    process.env.KAPSO_TEMPLATE_NAME = 'owner_alert'
    const requests = stubKapso(windowClosed, sent)

    await sendWhatsAppNotification('طلب جديد #42\n\nالمنتجات:\n- Oud Oil × 2\t(15.00 KWD)')

    assert.strictEqual(requests.length, 2)
    assert.strictEqual(requests[1].body.type, 'template')
    assert.strictEqual(requests[1].body.template?.name, 'owner_alert')
    assert.strictEqual(requests[1].body.template?.language.code, 'ar')
    assert.strictEqual(
      requests[1].body.template?.components[0].parameters[0].text,
      'طلب جديد #42 | المنتجات: | - Oud Oil × 2 (15.00 KWD)',
    )
  })

  it('falls back to the template when Kapso itself rejects the closed window', async () => {
    process.env.KAPSO_TEMPLATE_NAME = 'owner_alert'
    // Kapso pre-checks the window and answers in its own shape, without Meta's code.
    const kapsoWindowClosed = () => Response.json(
      { error: 'Cannot send non-template messages outside the 24-hour window.', next_steps: 'Send a WhatsApp template message to reopen the session.' },
      { status: 422 },
    )
    const requests = stubKapso(kapsoWindowClosed, sent)

    await sendWhatsAppNotification('test')

    assert.strictEqual(requests.length, 2)
    assert.strictEqual(requests[1].body.type, 'template')
  })

  it('sends an order alert with the order template and its six variables', async () => {
    process.env.KAPSO_TEMPLATE_NAME = 'owner_alert'
    process.env.KAPSO_ORDER_TEMPLATE_NAME = 'store_alert'
    const requests = stubKapso(windowClosed, sent)

    await sendWhatsAppNotification(buildOrderNotification({ id: 42, total: 35.5 }, { name_en: 'Ahmed', email: 'a@test.com' }, []))

    assert.strictEqual(requests[1].body.template?.name, 'store_alert')
    assert.strictEqual(requests[1].body.template?.components[0].parameters.length, 6)
    assert.strictEqual(requests[1].body.template?.components[0].parameters[0].text, '42')
  })

  it('sends an order alert with the generic template when no order template is set', async () => {
    process.env.KAPSO_TEMPLATE_NAME = 'owner_alert'
    const requests = stubKapso(windowClosed, sent)

    await sendWhatsAppNotification(buildOrderNotification({ id: 42, total: 35.5 }, undefined, []))

    assert.strictEqual(requests[1].body.template?.name, 'owner_alert')
    assert.strictEqual(requests[1].body.template?.components[0].parameters.length, 1)
  })

  it('uses the generic template for non-order alerts even when an order template is set', async () => {
    process.env.KAPSO_TEMPLATE_NAME = 'owner_alert'
    process.env.KAPSO_ORDER_TEMPLATE_NAME = 'store_alert'
    const requests = stubKapso(windowClosed, sent)

    await sendWhatsAppNotification('✅ تم توصيل الطلب #42 بنجاح')

    assert.strictEqual(requests[1].body.template?.name, 'owner_alert')
  })

  it('gives up without retrying when no template is configured', async () => {
    const requests = stubKapso(windowClosed)

    await sendWhatsAppNotification('test')

    assert.strictEqual(requests.length, 1)
  })
})

describe('sendWhatsAppNotification — failures', () => {
  it('retries a rate-limited send', async () => {
    const requests = stubKapso(() => Response.json({ error: 'Rate limit exceeded' }, { status: 429 }), sent)

    await sendWhatsAppNotification('test')

    assert.strictEqual(requests.length, 2)
  })

  it('does not retry a rejected API key', async () => {
    const requests = stubKapso(() => Response.json({ error: { message: 'Invalid API key', code: 401 } }, { status: 401 }))

    await sendWhatsAppNotification('test')

    assert.strictEqual(requests.length, 1)
  })

  it('does not throw when the network is down', async () => {
    globalThis.fetch = (async () => { throw new Error('fetch failed: ENOTFOUND api.kapso.ai') }) as typeof fetch

    await assert.doesNotReject(sendWhatsAppNotification('test'))
  })
})
