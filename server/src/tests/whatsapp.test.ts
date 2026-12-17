import { describe, it, beforeEach, type TestContext } from 'node:test'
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
  it('fills the order template variables in template order, each on one line', () => {
    const { templateParams } = buildOrderNotification(
      { id: 42, total: 35.505 },
      { name_en: 'Ahmed', email: 'a@test.com' },
      [{ name_en: 'Oud Oil', quantity: 2, unit_price: 15 }, { name_en: 'Incense', quantity: 1, unit_price: 5.505 }],
      'Salmiya, Block 10',
      '🚚 تم إرسال الطلب للتوصيل\nكود التوصيل: A1B2',
    )
    assert.deepStrictEqual(templateParams, [
      '42',
      '35.505',
      'Ahmed (a@test.com)',
      'Oud Oil × 2 (15.000 KWD), Incense × 1 (5.505 KWD)',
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

describe('sendWhatsAppNotification', () => {
  it('posts free-form text to every configured number with the API key', async () => {
    process.env.WHATSAPP_NOTIFY_NUMBER = '+965 1234 5678, 96587654321'
    const requests = stubKapso(sent)

    await sendWhatsAppNotification('Line 1\nLine 2')

    assert.strictEqual(requests[0].url, 'https://api.kapso.ai/meta/whatsapp/v24.0/647015955153740/messages')
    assert.strictEqual(requests[0].headers.get('X-API-Key'), 'test-api-key')
    assert.deepStrictEqual(requests.map((r) => r.body.to), ['96512345678', '96587654321'])
    assert.strictEqual(requests[0].body.text?.body, 'Line 1\nLine 2')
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

  it('flattens the message onto one line for the template fallback', async () => {
    process.env.KAPSO_TEMPLATE_NAME = 'owner_alert'
    const requests = stubKapso(windowClosed, sent)

    await sendWhatsAppNotification('طلب جديد #42\n\nالمنتجات:\n- Oud Oil × 2\t(15.00 KWD)')

    assert.strictEqual(requests[1].body.template?.name, 'owner_alert')
    assert.strictEqual(requests[1].body.template?.language.code, 'ar')
    assert.strictEqual(
      requests[1].body.template?.components[0].parameters[0].text,
      'طلب جديد #42 | المنتجات: | - Oud Oil × 2 (15.00 KWD)',
    )
  })

  it('recognises Kapso\'s own closed-window rejection, which lacks Meta\'s error code', async () => {
    process.env.KAPSO_TEMPLATE_NAME = 'owner_alert'
    const kapsoWindowClosed = () => Response.json(
      { error: 'Cannot send non-template messages outside the 24-hour window.', next_steps: 'Send a WhatsApp template message to reopen the session.' },
      { status: 422 },
    )
    const requests = stubKapso(kapsoWindowClosed, sent)

    await sendWhatsAppNotification('test')

    assert.strictEqual(requests[1].body.type, 'template')
  })

  it('picks the six-variable order template for order alerts and the generic one otherwise', async () => {
    process.env.KAPSO_TEMPLATE_NAME = 'owner_alert'
    process.env.KAPSO_ORDER_TEMPLATE_NAME = 'store_alert'
    const order = buildOrderNotification({ id: 42, total: 35.5 }, { name_en: 'Ahmed', email: 'a@test.com' }, [])

    let requests = stubKapso(windowClosed, sent)
    await sendWhatsAppNotification(order)
    assert.strictEqual(requests[1].body.template?.name, 'store_alert')
    assert.strictEqual(requests[1].body.template?.components[0].parameters.length, 6)

    requests = stubKapso(windowClosed, sent)
    await sendWhatsAppNotification('✅ تم توصيل الطلب #42 بنجاح')
    assert.strictEqual(requests[1].body.template?.name, 'owner_alert')

    delete process.env.KAPSO_ORDER_TEMPLATE_NAME
    requests = stubKapso(windowClosed, sent)
    await sendWhatsAppNotification(order)
    assert.strictEqual(requests[1].body.template?.name, 'owner_alert')
    assert.strictEqual(requests[1].body.template?.components[0].parameters.length, 1)
  })

  describe('failures', () => {
    // Retry backoff resolves immediately so these tests don't sleep.
    const skipBackoff = (t: TestContext) => t.mock.method(globalThis, 'setTimeout', (fn: () => void) => { fn(); return 0 })

    it('retries rate limits but not permanent rejections', async (t) => {
      skipBackoff(t)
      let requests = stubKapso(() => Response.json({ error: 'Rate limit exceeded' }, { status: 429 }), sent)
      assert.equal(await sendWhatsAppNotification('test'), true)
      assert.strictEqual(requests.length, 2)

      requests = stubKapso(() => Response.json({ error: { message: 'Invalid API key', code: 401 } }, { status: 401 }))
      assert.equal(await sendWhatsAppNotification('test'), false)
      assert.strictEqual(requests.length, 1)

      requests = stubKapso(windowClosed)
      await sendWhatsAppNotification('test')
      assert.strictEqual(requests.length, 1, 'a closed window with no template configured is permanent')
    })

    it('does not throw when the network is down', async (t) => {
      skipBackoff(t)
      globalThis.fetch = (async () => { throw new Error('fetch failed: ENOTFOUND api.kapso.ai') }) as typeof fetch
      await assert.doesNotReject(sendWhatsAppNotification('test'))
    })
  })
})
