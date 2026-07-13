import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert'

// These are read into module-level consts on first import, so they must be
// set before `armada.js` is ever imported. `tsx --test` runs each test file
// in its own process, so this is safe and isolated from other test files.
process.env.ARMADA_API_KEY = 'test-armada-key'
process.env.ARMADA_API_SECRET = 'test-armada-secret'
process.env.ARMADA_BRANCH_QURAIN = 'q'.repeat(24)
process.env.ARMADA_BRANCH_FAHAD = 'f'.repeat(24)
process.env.ARMADA_BRANCH_BNEID = 'b'.repeat(24)

const originalFetch = globalThis.fetch

function makeFakeResponse(status: number, jsonBody: unknown): Response {
  const text = JSON.stringify(jsonBody)
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: '',
    text: async () => text,
    json: async () => jsonBody,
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

function parseBody(init?: RequestInit): Record<string, unknown> {
  try { return JSON.parse(String(init?.body || '{}')) } catch { return {} }
}

beforeEach(() => {
  globalThis.fetch = originalFetch
})

// IMPORTANT: verified directly against the REAL live Armada API on
// 2026-07-13 (not just the published OpenAPI docs, which turned out to be
// wrong here). Confirmed facts baked into these tests:
//   - POST /v2/deliveries/estimate only supports destination_format =
//     `location_format`. Sending `kuwait_format` returns
//     400 {"message":"destination_format: unsupported format"}.
//   - The estimate response body field is `delivery_fee` (the SAME name as
//     the create-delivery response), NOT `fee` as the OpenAPI spec claims.
// A previous fix here incorrectly "corrected" the field name to `fee` based
// on that spec and also tried kuwait_format first — that combination made
// every real estimate call return null and silently fall back to the flat
// DELIVERY_FEE env value for every single order. These tests lock in the
// verified-correct behavior so that regression can't silently come back.
describe('estimateFee — matches the real (verified) Armada API, not the published docs', () => {
  it('uses location_format (only supported destination_format) and reads `delivery_fee`', async () => {
    const { estimateFee } = await import('../../lib/armada.js')

    let capturedBody: Record<string, unknown> = {}
    let callCount = 0
    globalThis.fetch = (async (_url: string | URL, init?: RequestInit) => {
      callCount++
      capturedBody = parseBody(init)
      return makeFakeResponse(200, { delivery_fee: 2.75, currency: 'KWD' })
    }) as typeof fetch

    const fee = await estimateFee({
      branchKey: 'qurain',
      address: { area: 'Salmiya', block: '1', street: '2', building: '3' },
    })

    assert.strictEqual(callCount, 1, 'should make exactly one estimate call — no failing kuwait_format attempt first')
    assert.strictEqual(capturedBody.destination_format, 'location_format')
    // No real lat/lng given here, so the area-centroid safety buffer (250
    // fils, set in beforeEach-free default) applies: 2.75 + 0.250 = 3.0.
    assert.strictEqual(fee, 3.0)
  })

  it('uses the real geocoded lat/lng when provided (e.g. from Nominatim), instead of the coarse area-centroid table', async () => {
    const { estimateFee } = await import('../../lib/armada.js')

    let capturedBody: Record<string, unknown> = {}
    globalThis.fetch = (async (_url: string | URL, init?: RequestInit) => {
      capturedBody = parseBody(init)
      return makeFakeResponse(200, { delivery_fee: 1.9 })
    }) as typeof fetch

    const fee = await estimateFee({
      branchKey: 'qurain',
      address: { area: 'السالمية', latitude: 29.3394, longitude: 48.0759 },
    })

    const destination = capturedBody.destination as Record<string, unknown>
    assert.strictEqual(destination.latitude, 29.3394)
    assert.strictEqual(destination.longitude, 48.0759)
    // No safety buffer applied — a real geocoded point doesn't need one.
    assert.strictEqual(fee, 1.9)
  })

  it('falls back to the approximate area-centroid (with safety buffer) when no real lat/lng is available', async () => {
    const { estimateFee } = await import('../../lib/armada.js')

    let capturedBody: Record<string, unknown> = {}
    globalThis.fetch = (async (_url: string | URL, init?: RequestInit) => {
      capturedBody = parseBody(init)
      return makeFakeResponse(200, { delivery_fee: 2.0 })
    }) as typeof fetch

    process.env.ARMADA_ESTIMATE_BUFFER_FILS = '250'
    const fee = await estimateFee({
      branchKey: 'qurain',
      address: { area: 'Fahaheel' },
    })

    const destination = capturedBody.destination as Record<string, unknown>
    assert.strictEqual(destination.latitude, 29.083, 'should use the Fahaheel centroid, not the generic Kuwait center')
    assert.strictEqual(fee, 2.25, 'approximate fallback should add the safety buffer (2.0 + 0.250 KWD)')
  })

  it('returns null when the estimate request fails', async () => {
    const { estimateFee } = await import('../../lib/armada.js')

    globalThis.fetch = (async () => makeFakeResponse(500, { message: 'down' })) as typeof fetch

    const fee = await estimateFee({ branchKey: 'qurain', address: { area: 'Jabriya' } })

    assert.strictEqual(fee, null)
  })

  it('regression: a `fee` field (no `delivery_fee`) must NOT be treated as the estimate — proves we read the real field name', async () => {
    const { estimateFee } = await import('../../lib/armada.js')

    globalThis.fetch = (async () => makeFakeResponse(200, { fee: 999, currency: 'KWD' })) as typeof fetch

    const fee = await estimateFee({ branchKey: 'qurain', address: { area: 'Hawally' } })

    assert.notStrictEqual(fee, 999)
    assert.strictEqual(fee, null, 'a response with only `fee` (no `delivery_fee`) should be treated as unparseable')
  })
})
