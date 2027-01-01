import { describe, it, beforeEach, mock } from 'node:test'
import assert from 'node:assert'

process.env.ARMADA_API_KEY = 'test-armada-key'
process.env.ARMADA_API_SECRET = 'test-armada-secret'
process.env.ARMADA_BRANCH_QURAIN = 'q'.repeat(24)
process.env.ARMADA_BRANCH_FAHAD = 'f'.repeat(24)
process.env.ARMADA_BRANCH_BNEID = 'b'.repeat(24)

const { estimateFee } = await import('../../lib/armada.js')

const originalFetch = globalThis.fetch

// Stubs fetch with one JSON answer and returns the request bodies it received.
function stubArmada(status: number, body: unknown): Record<string, unknown>[] {
  const requests: Record<string, unknown>[] = []
  globalThis.fetch = (async (_url: string | URL, init?: RequestInit) => {
    requests.push(JSON.parse(String(init?.body || '{}')))
    return Response.json(body, { status })
  }) as typeof fetch
  return requests
}

beforeEach(() => {
  globalThis.fetch = originalFetch
})

describe('estimateFee matches the real (verified) Armada API, not the published docs', () => {
  it('sends one location_format request and reads `delivery_fee`', async () => {
    const requests = stubArmada(200, { delivery_fee: 2.75, currency: 'KWD' })

    const fee = await estimateFee({ branchKey: 'qurain', address: { area: 'Salmiya', block: '1', street: '2', building: '3' } })

    assert.strictEqual(requests.length, 1, 'no failing kuwait_format attempt first')
    assert.strictEqual(requests[0].destination_format, 'location_format')
    assert.strictEqual(fee, 3.0)
  })

  it('uses real coordinates when known, else the area centroid plus a safety buffer', async () => {
    let requests = stubArmada(200, { delivery_fee: 1.9 })
    assert.strictEqual(await estimateFee({ branchKey: 'qurain', address: { area: 'السالمية', latitude: 29.3394, longitude: 48.0759 } }), 1.9)
    assert.deepStrictEqual(
      [(requests[0].destination as Record<string, unknown>).latitude, (requests[0].destination as Record<string, unknown>).longitude],
      [29.3394, 48.0759],
    )

    process.env.ARMADA_ESTIMATE_BUFFER_FILS = '250'
    requests = stubArmada(200, { delivery_fee: 2.0 })
    assert.strictEqual(await estimateFee({ branchKey: 'qurain', address: { area: 'Fahaheel' } }), 2.25)
    assert.strictEqual((requests[0].destination as Record<string, unknown>).latitude, 29.083, 'Fahaheel centroid, not the generic Kuwait center')
  })

  it('returns null for failed requests and for a `fee` field without `delivery_fee`', async () => {
    stubArmada(500, { message: 'down' })
    assert.strictEqual(await estimateFee({ branchKey: 'qurain', address: { area: 'Jabriya' } }), null)

    stubArmada(200, { fee: 999, currency: 'KWD' })
    assert.strictEqual(await estimateFee({ branchKey: 'qurain', address: { area: 'Hawally' } }), null)
  })

  it('remembers a failure for 30 seconds, for that address only', async () => {
    mock.timers.enable({ apis: ['Date'] })
    try {
      const estimate = (street: string) => estimateFee({ branchKey: 'qurain', address: { area: 'Salwa', street } })
      stubArmada(503, { message: 'down' })
      assert.strictEqual(await estimate('1'), null)

      const requests = stubArmada(200, { delivery_fee: 2 })
      mock.timers.tick(30_000)
      assert.strictEqual(await estimate('1'), null)
      assert.strictEqual(requests.length, 0)
      assert.strictEqual(await estimate('2'), 2.25)
      mock.timers.tick(1)
      assert.strictEqual(await estimate('1'), 2.25)
    } finally { mock.timers.reset() }
  })

  it('keeps a fee when another request for the same address fails later', async () => {
    // The estimate and the checkout leave out an empty field in different ways.
    let empty: string | undefined = ''
    const estimate = () => estimateFee({ branchKey: 'qurain', address: { area: 'Bayan', block: empty, building: empty } })
    let fail!: (reason: Error) => void
    globalThis.fetch = () => new Promise((_resolve, reject) => { fail = reject })
    const slow = estimate()
    stubArmada(200, { delivery_fee: 2 })
    assert.strictEqual(await estimate(), 2.25)
    fail(new Error('timeout'))
    assert.strictEqual(await slow, null)
    const requests = stubArmada(503, { message: 'down' })
    empty = undefined
    assert.strictEqual(await estimate(), 2.25)
    assert.strictEqual(requests.length, 0)
  })
})
