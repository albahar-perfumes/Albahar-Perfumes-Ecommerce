import { describe, it, before, after } from 'node:test'
import assert from 'node:assert'
import { createFullTestApp, type TestApp } from '../helpers.js'

describe('store settings', () => {
  let app: TestApp
  before(async () => { app = await createFullTestApp() })
  after(() => { app.server.close() })

  it('publishes validated settings immediately and only lets settings editors save', async () => {
    const save = (token: string, values: object) => app.fetch('/api/admin/settings', {
      method: 'PATCH', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(values),
    })
    const read = async () => (await (await app.fetch('/api/settings')).json() as { data: Record<string, unknown> }).data
    const viewer = await app.loginAs('staff', ['view_orders'])
    assert.equal((await save(viewer.token, { deliveryFee: 1 })).status, 403)
    const editor = await app.loginAs('staff', ['edit_store_settings'])
    assert.equal((await read()).cashOrderLimit, 100)
    assert.equal((await read()).homepageVideoEnabled, false)
    assert.equal((await read()).returnDays, 14)
    const changes = { deliveryFee: 1.25, whatsapp: '96555551111', homepageVideoEnabled: true }
    assert.equal((await save(editor.token, changes)).status, 200)
    for (const bad of [{ deliveryFee: -1 }, { cashOrderLimit: '5' }, { instagram: 'javascript:void(0)' }, { internal: true }]) {
      assert.equal((await save(editor.token, bad)).status, 400)
    }
    const settings = await read()
    assert.equal(settings.deliveryFee, 1.25)
    assert.equal(settings.whatsapp, changes.whatsapp)
    assert.equal(settings.homepageVideoEnabled, true)
    assert.deepEqual(Object.keys(settings).sort(), ['announcement', 'cashOrderLimit', 'deliveryEstimate', 'deliveryFee', 'email', 'facebook', 'freeDeliveryThreshold', 'homepageVideoEnabled', 'instagram', 'phone', 'popularSearches', 'returnDays', 'returns', 'shipping', 'snapchat', 'tiktok', 'whatsapp'])
  })

  it('publishes an ordered list of bilingual searches and lets settings editors clear it', async () => {
    const edit = (token: string, popularSearches: unknown) => app.fetch('/api/admin/settings', {
      method: 'PATCH', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ popularSearches }),
    })
    const read = async () => (await (await app.fetch('/api/settings')).json() as { data: { popularSearches: object[] } }).data.popularSearches
    const editor = await app.loginAs('staff', ['edit_store_settings'])
    const author = await app.loginAs('staff', ['manage_pages_and_content'])
    const terms = [{ ar: 'ورد', en: 'Rose' }, { ar: 'عود', en: 'Oud' }]
    assert.ok((await read()).length)
    assert.equal((await edit(author.token, terms)).status, 403)
    assert.equal((await edit(editor.token, terms)).status, 200)
    for (const bad of [[{ ar: 'عود' }], [{ ar: '\u200f', en: 'Oud' }], [{ ...terms[0], url: '/blog' }],
      [{ ...terms[0], en: 'A'.repeat(61) }], Array(13).fill(terms[0])]) {
      assert.equal((await edit(editor.token, bad)).status, 400)
    }
    assert.deepEqual(await read(), terms)
    assert.equal((await edit(editor.token, [])).status, 200)
    assert.deepEqual(await read(), [])
  })

  it('publishes only the policy translations staff set and lets them clear one language', async () => {
    const { token } = await app.loginAs('staff', ['edit_store_settings'])
    const save = (changes: object) => app.fetch('/api/admin/settings', {
      method: 'PATCH', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(changes),
    })
    const read = async () => (await (await app.fetch('/api/settings')).json() as { data: { shipping: object; returns: object } }).data
    assert.deepEqual((await read()).shipping, { ar: '', en: '' })
    assert.equal((await save({ shipping: { ar: 'الشحن', en: 'Ship' }, returns: { en: 'Exchange' } })).status, 200)
    assert.equal((await save({ shipping: { en: '' }, returns: { ar: 'استبدال' } })).status, 200)
    assert.equal((await save({ returns: { en: 42 } })).status, 400)
    const settings = await read()
    assert.deepEqual(settings.shipping, { ar: 'الشحن', en: '' })
    assert.deepEqual(settings.returns, { ar: 'استبدال', en: 'Exchange' })
  })

  it('charges the saved fallback below the free delivery threshold after discounts', async () => {
    const owner = await app.loginAs('owner')
    const saved = await app.fetch('/api/admin/settings', { headers: { Authorization: `Bearer ${owner.token}` }, method: 'PATCH', body: JSON.stringify({ deliveryFee: 2.75, freeDeliveryThreshold: 1500 }) })
    assert.equal(saved.status, 200)
    const { token } = await app.loginAs('customer')
    for (const [coupon_code, expected_total] of [['PERCENT10', 1352.75], [undefined, 1500]]) {
      const result = await app.fetch('/api/checkout', { method: 'POST', headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ items: [{ product_id: 2, quantity: 1 }], address_id: 1, coupon_code, expected_total }) })
      assert.equal(result.status, 200)
    }
  })

  it('merges edits to individual translations without republishing older text', async () => {
    const editor = await app.loginAs('staff', ['edit_store_settings'])
    const update = (announcement: object) => app.fetch('/api/admin/settings', {
      method: 'PATCH', headers: { Authorization: `Bearer ${editor.token}` }, body: JSON.stringify({ announcement }),
    })
    assert.equal((await update({ enabled: true })).status, 400)
    assert.equal((await update({ en: 'Delivery today' })).status, 200)
    assert.equal((await update({ ar: 'التوصيل اليوم', enabled: true })).status, 200)
    const { data } = await (await app.fetch('/api/settings')).json() as { data: { announcement: object } }
    assert.deepEqual(data.announcement, { ar: 'التوصيل اليوم', en: 'Delivery today', enabled: true, link: '' })
  })
})
