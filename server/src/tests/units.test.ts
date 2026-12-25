import { describe, it, before } from 'node:test'
import assert from 'node:assert'
import { createHmac } from 'node:crypto'
import { signToken, verifyToken, resetSecretForTesting } from '../../lib/token.js'
import { isValidTransition } from '../../lib/orderState.js'
import { upayHeaders } from '../../routes/payments/core.js'
import { sanitizeSearchQuery } from '../../lib/search.js'
import { reviewerName } from '../../lib/reviewerName.js'

const SECRET = 'test-secret-32-bytes-xxxxxxxxxxxxxx'

// Signs an arbitrary payload the way lib/token.ts does, to forge expired and legacy tokens.
function rawToken(payload: Record<string, unknown>): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `${encoded}.${createHmac('sha256', SECRET).update(encoded).digest('base64url')}`
}

describe('session tokens', () => {
  before(() => {
    process.env.TOKEN_SECRET = SECRET
    resetSecretForTesting()
  })

  it('round-trips claims through sign and verify', () => {
    const payload = verifyToken(signToken(1, 'test@test.com', 'customer', 1))
    assert.strictEqual(payload?.id, 1)
    assert.strictEqual(payload?.role, 'customer')
    assert.ok(payload.exp > payload.iat)
  })

  it('rejects expired, tampered and malformed tokens', () => {
    const now = Math.floor(Date.now() / 1000)
    assert.strictEqual(verifyToken(rawToken({ id: 1, email: 'x@x.com', role: 'customer', iat: now - 100, exp: now - 1 })), null)
    const token = signToken(1, 'test@test.com', 'customer', 1)
    assert.strictEqual(verifyToken(`${token.slice(0, token.lastIndexOf('.'))}.${'A'.repeat(43)}`), null)
    assert.strictEqual(verifyToken('not-a-valid-token-at-all'), null)
  })

  it('accepts a legacy token without the session version field', () => {
    const now = Math.floor(Date.now() / 1000)
    const result = verifyToken(rawToken({ id: 1, email: 'x@x.com', role: 'admin', iat: now - 10, exp: now + 3600 }))
    assert.ok(result, 'legacy token should still verify')
    assert.strictEqual(result.v, undefined, 'session.ts defaults a missing v to 1')
  })
})

describe('order status transitions', () => {
  it('follows the fulfilment path and refuses to reopen finished orders', () => {
    for (const [from, to] of [['placed', 'confirmed'], ['confirmed', 'packed'], ['packed', 'dispatched'], ['dispatched', 'delivered'], ['placed', 'cancelled'], ['dispatched', 'delivery_failed'], ['delivery_failed', 'confirmed'], ['delivered', 'returned']]) {
      assert.ok(isValidTransition(from, to), `${from} -> ${to}`)
    }
    for (const [from, to] of [['delivered', 'cancelled'], ['cancelled', 'placed'], ['dispatched', 'confirmed'], ['confirmed', 'delivered'], ['returned','confirmed'], ['nonexistent', 'confirmed']]) {
      assert.strictEqual(isValidTransition(from, to), false, `${from} -> ${to}`)
    }
  })
})

describe('uPayments HMAC request signing', () => {
  // Expected values computed independently (Python hmac) with this dummy secret.
  const secret = 'sk_test_dummy_secret_for_hmac_unit_tests'

  it('signs timestamp + METHOD + path + body as base64 HMAC-SHA256', (t) => {
    t.mock.method(Date, 'now', () => 1718365200_000)
    const post = upayHeaders('POST', 'charge', '{"amount":100,"currency":"USD","order_id":"ORD123"}', secret)
    assert.strictEqual(post['X-Timestamp'], '1718365200')
    assert.strictEqual(post['X-Signature'], '4WUJn+h8IOB/9iVua3vSh7aQZDu1wNShV9pICNw4D5o=')

    const get = upayHeaders('GET', 'get-payment-status/abc', '', secret)
    assert.strictEqual(get['X-Signature'], 'GxmWkZRCs64BnIMap3OJFklfG8Y+AU5YAxGURVVbqyo=')
    assert.strictEqual(get['Content-Type'], undefined)

    assert.strictEqual(upayHeaders('GET', 'get-payment-status/abc', '', '')['X-Signature'], undefined)
  })
})

describe('search input sanitizer', () => {
  it('strips FTS5 syntax and quotes but keeps Arabic and accented words', () => {
    assert.strictEqual(sanitizeSearchQuery('عود كمبودي'), 'عود كمبودي')
    assert.strictEqual(sanitizeSearchQuery('crème fraîche'), 'crème fraîche')
    const result = sanitizeSearchQuery(`عود* AND "مسك" OR (زيت) ' 1=1`)
    for (const forbidden of ['*', '"', '(', ')', "'", '=']) {
      assert.ok(!result.includes(forbidden), `should strip ${forbidden}`)
    }
    for (const word of ['عود', 'مسك', 'زيت']) assert.ok(result.includes(word))
  })
})

it('shortens a clear account name to the first name and last initial', () => {
  for (const [account, shown] of [
    ['Faisal Al Mutairi', 'Faisal M.'], ['Faisal Al-Mutairi', 'Faisal M.'], ['Faisal AlMutairi', 'Faisal M.'], ['Faisal Almutairi', 'Faisal A.'],
    ['FAISAL ALMUTAIRI', 'Faisal A.'], ['faisal al-mutairi', 'Faisal M.'], ["Jane O'Brien", 'Jane O.'], ['Zoë Marie Smith', 'Zoë S.'],
    ['فيصل المطيري', 'فيصل م.'], ['نورة بنت سعد العتيبي', 'نورة ع.'], ['نورة المُطيري', 'نورة م.'], ['فيصل الْمطيري', 'فيصل م.'], ['شيخة الصباح', 'شيخة ص.'], ['عبد الرحمن المطيري', 'عبد الرحمن م.'], ['عبدالله الكندري', 'عبدالله ك.'], ['نورالدين حسن', 'نورالدين ح.'], ['عبد الرحمن', null],
    ['Smith', null], ['janesmith', null], ['جابرالمطيري', null], ['JaneSmith Doe', null], ['Jane-Ann Smith', null], ['  ', null], ['Jane -', null],
    ['Dr. Smith', null], ['Dr Smith', null], ['Sir John Smith', null], ['د المطيري', null], ['الدكتور محمد المطيري', null], ['الشيخ فيصل المطيري', null], ['الأستاذة سارة أحمد', null], ['أبو خالد المطيري', null], ['أم خالد', null], ['Al Mutairi', null],
    ['Min O', null], ['Min AlO', null], ['Min AlA', null], ['نورة الم', null], ['نورة ال-ا', null], ["Faisal AlO'Neil", 'Faisal O.'], ['Faisal Al-M', null], ['Smith Jr', null], ['SMITH III', null], ['Smith Jr MD', null], ['Min AlO Jr', null], ['John Smith Jr', 'John S.'], ['Smith Jnr', null], ['Jane Doe Senior', 'Jane D.'], ['المطيري الابن', null], ['Md Rahman', 'Md R.'], ['عبد الرحمن م', null], ['Smith, Jane', null], ['Smith \u0326 Jane', null], ['Jane\u0651 Smith', null], ['Smith\uff0c Jane', null], ['Smith\u060c Jane', null], ['Smith \u01c0 Jane', null], ['Jane Smith2', null], ['سارة ۴', null],
    ['Jane Smith\u200bDoe', null], ['Jane\u034fSmith Doe', null], ['Jane\u00a0Smith', null], ['سارة Smith', null],
  ] as const) assert.equal(reviewerName(account), shown, account)
})
