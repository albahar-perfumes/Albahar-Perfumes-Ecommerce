import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert'

const originalFetch = globalThis.fetch

function makeFakeResponse(status: number, body: string): Response {
  return {
    ok: status >= 200 && status < 300 && !body.includes('ERROR'),
    status,
    statusText: '',
    text: async () => body,
    json: async () => { try { return JSON.parse(body) } catch { return {} } },
    headers: new Headers(),
    redirected: false,
    type: 'basic',
    url: '',
    clone: () => { throw new Error('not implemented') },
    body: null,
    bodyUsed: false,
    bytes: async () => new Uint8Array(),
    arrayBuffer: async () => new ArrayBuffer(0),
    blob: async () => new Blob(),
    formData: async () => new FormData(),
  } as unknown as Response
}

function setEnv(phone: string, apikey: string) {
  process.env.WHATSAPP_NOTIFY_NUMBER = phone
  process.env.WHATSAPP_CALLMEBOT_APIKEY = apikey
  delete process.env.ULTRAMSG_INSTANCE
  delete process.env.ULTRAMSG_TOKEN
  delete process.env.ULTRAMSG_TO
}

beforeEach(() => {
  globalThis.fetch = originalFetch
  delete process.env.WHATSAPP_NOTIFY_NUMBER
  delete process.env.WHATSAPP_CALLMEBOT_APIKEY
  delete process.env.ULTRAMSG_INSTANCE
  delete process.env.ULTRAMSG_TOKEN
  delete process.env.ULTRAMSG_TO
})

describe('buildOrderNotification', () => {
  it('formats order with all details', async () => {
    const { buildOrderNotification } = await import('../../lib/whatsapp.js')
    const msg = buildOrderNotification(
      { id: 42, total: 35.5 },
      { name_en: 'Ahmed', email: 'a@test.com' },
      [{ name_en: 'Oud Oil', quantity: 2, unit_price: 15 }, { name_en: 'Bakhoor', quantity: 1, unit_price: 5.5 }],
      'Salmiya, Block 10, Street 5',
    )
    assert.ok(msg.includes('#42'), 'should include order number')
    assert.ok(msg.includes('Ahmed'), 'should include customer name')
    assert.ok(msg.includes('a@test.com'), 'should include email')
    assert.ok(msg.includes('35.50 KWD'), 'should include formatted total')
    assert.ok(msg.includes('Oud Oil × 2'), 'should include item with quantity')
    assert.ok(msg.includes('Bakhoor'), 'should include second item')
    assert.ok(msg.includes('15.00'), 'should include unit price')
    assert.ok(msg.includes('Salmiya'), 'should include shipping address')
  })

  it('handles missing user gracefully', async () => {
    const { buildOrderNotification } = await import('../../lib/whatsapp.js')
    const msg = buildOrderNotification(
      { id: 1, total: 10 },
      undefined,
      [],
    )
    assert.ok(msg.includes('غير معروف'), 'should show unknown for missing user')
    assert.ok(msg.includes('غير محدد'), 'should show unspecified for missing address')
    assert.ok(msg.includes('#1'), 'should include order number')
    assert.ok(msg.includes('10.00'), 'should include total')
  })

  it('handles empty items list', async () => {
    const { buildOrderNotification } = await import('../../lib/whatsapp.js')
    const msg = buildOrderNotification(
      { id: 7, total: 0 },
      { name_en: 'Guest', email: 'g@t.com' },
      [],
    )
    assert.ok(msg.includes('(بدون منتجات)'), 'should show empty items placeholder')
    assert.ok(msg.includes('#7'), 'should include order number')
  })

  it('always includes Arabic intro line', async () => {
    const { buildOrderNotification } = await import('../../lib/whatsapp.js')
    const msg = buildOrderNotification({ id: 1, total: 0 }, { name_en: 'X', email: 'x@y' }, [])
    assert.ok(msg.startsWith('🛍️ طلب جديد'), 'should start with Arabic order intro')
  })
})

describe('sendCallMeBot — success path', () => {
  it('sends request with correctly formatted URL and returns void on success', async () => {
    setEnv('96512345678', 'test-api-key-1234')
    let capturedUrl = ''
    globalThis.fetch = (async (url: string | URL, _init?: RequestInit) => {
      capturedUrl = String(url)
      return makeFakeResponse(200, 'Message queued. You have 30 messages remaining.')
    }) as typeof fetch

    const { sendCallMeBot } = await import('../../lib/whatsapp.js')
    await sendCallMeBot('Hello world')

    assert.ok(capturedUrl.startsWith('https://api.callmebot.com/whatsapp.php'), 'should hit CallMeBot endpoint')
    assert.ok(capturedUrl.includes('phone=96512345678'), 'should include phone number')
    assert.ok(capturedUrl.includes('apikey=test-api-key-1234'), 'should include API key')
    assert.ok(capturedUrl.includes('text=Hello%20world'), 'should URL-encode message')
  })

  it('encodes special characters and newlines in message', async () => {
    setEnv('+96599999999', 'key-abc')
    let capturedUrl = ''
    globalThis.fetch = (async (url: string | URL) => {
      capturedUrl = String(url)
      return makeFakeResponse(200, 'OK')
    }) as typeof fetch

    const { sendCallMeBot } = await import('../../lib/whatsapp.js')
    await sendCallMeBot('Line 1\nLine 2 & special? chars=val')

    assert.ok(capturedUrl.includes('Line%201%0ALine%202'), 'should encode newlines as %0A')
    assert.ok(capturedUrl.includes('%26'), 'should encode ampersand')
    assert.ok(capturedUrl.includes('%3F'), 'should encode question mark')
    assert.ok(capturedUrl.includes('%3D'), 'should encode equals sign')
  })

  it('truncates message to 4000 characters', async () => {
    setEnv('+9651', 'k')
    let capturedUrl = ''
    globalThis.fetch = (async (url: string | URL) => {
      capturedUrl = String(url)
      return makeFakeResponse(200, 'OK')
    }) as typeof fetch

    const { sendCallMeBot } = await import('../../lib/whatsapp.js')
    const long = 'A'.repeat(5000)
    await sendCallMeBot(long)

    const decoded = decodeURIComponent(capturedUrl)
    // Message capped at 4000 chars before encoding
    assert.ok(decoded.length <= 4200, 'message should be truncated to ~4000 chars')
  })

  it('skips silently when env vars are not set', async () => {
    delete process.env.WHATSAPP_NOTIFY_NUMBER
    delete process.env.WHATSAPP_CALLMEBOT_APIKEY
    let called = false
    globalThis.fetch = (async () => { called = true; return makeFakeResponse(200, 'OK') }) as typeof fetch

    const { sendCallMeBot } = await import('../../lib/whatsapp.js')
    await sendCallMeBot('should not be sent')

    assert.ok(!called, 'should not call fetch when env vars missing')
  })

  it('skips when phone is set but API key is empty', async () => {
    setEnv('+96512345678', '')
    let called = false
    globalThis.fetch = (async () => { called = true; return makeFakeResponse(200, 'OK') }) as typeof fetch

    const { sendCallMeBot } = await import('../../lib/whatsapp.js')
    await sendCallMeBot('msg')

    assert.ok(!called, 'should not call fetch when API key is empty')
  })
})

describe('sendCallMeBot — resiliency path', () => {
  it('does not throw on HTTP 500 error', async () => {
    setEnv('+9651', 'k1')
    globalThis.fetch = (async () => makeFakeResponse(500, 'Internal Server Error')) as typeof fetch

    const { sendCallMeBot } = await import('../../lib/whatsapp.js')
    await assert.doesNotReject(
      sendCallMeBot('test'),
    )
  })

  it('does not throw when CallMeBot returns ERROR in body', async () => {
    setEnv('+9651', 'bad-key')
    globalThis.fetch = (async () => makeFakeResponse(200, 'ERROR: invalid API key')) as typeof fetch

    const { sendCallMeBot } = await import('../../lib/whatsapp.js')
    await assert.doesNotReject(
      sendCallMeBot('test'),
    )
  })

  it('does not throw on network timeout / DNS failure', async () => {
    setEnv('+9651', 'k2')
    globalThis.fetch = (async () => { throw new Error('fetch failed: ENOTFOUND api.callmebot.com') }) as typeof fetch

    const { sendCallMeBot } = await import('../../lib/whatsapp.js')
    await assert.doesNotReject(
      sendCallMeBot('test'),
    )
  })

  it('does not throw on rate limit response', async () => {
    setEnv('+9651', 'k3')
    globalThis.fetch = (async () => makeFakeResponse(200, 'Too many requests. Try again later.')) as typeof fetch

    const { sendCallMeBot } = await import('../../lib/whatsapp.js')
    await assert.doesNotReject(
      sendCallMeBot('test'),
    )
  })

  it('does not throw on empty response body', async () => {
    setEnv('+9651', 'k4')
    globalThis.fetch = (async () => makeFakeResponse(200, '')) as typeof fetch

    const { sendCallMeBot } = await import('../../lib/whatsapp.js')
    await assert.doesNotReject(
      sendCallMeBot('test'),
    )
  })
})

describe('sendWhatsAppNotification — dual provider fallback', () => {
  it('calls CallMeBot when UltraMsg is not configured', async () => {
    setEnv('+9651', 'cb-key')
    delete process.env.ULTRAMSG_INSTANCE
    delete process.env.ULTRAMSG_TOKEN
    delete process.env.ULTRAMSG_TO

    let callMeBotCalled = false
    globalThis.fetch = (async (url: string | URL) => {
      const s = String(url)
      if (s.includes('callmebot.com')) callMeBotCalled = true
      return makeFakeResponse(200, 'OK')
    }) as typeof fetch

    const { sendWhatsAppNotification } = await import('../../lib/whatsapp.js')
    await sendWhatsAppNotification('Order #99 confirmed')

    assert.ok(callMeBotCalled, 'should call CallMeBot when UltraMsg is not configured')
  })

  it('does not throw even when both providers fail', async () => {
    setEnv('+9651', 'cb-key')
    process.env.ULTRAMSG_INSTANCE = 'fake'
    process.env.ULTRAMSG_TOKEN = 'fake-token'
    process.env.ULTRAMSG_TO = '+9651'

    globalThis.fetch = (async () => { throw new Error('network down') }) as typeof fetch

    const { sendWhatsAppNotification } = await import('../../lib/whatsapp.js')
    await assert.doesNotReject(
      sendWhatsAppNotification('test message'),
    )
  })
})
