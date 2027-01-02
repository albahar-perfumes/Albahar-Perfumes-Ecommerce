import { describe, it, before, after } from 'node:test'
import assert from 'node:assert'
import { createFullTestApp, type TestApp } from '../helpers.js'
import { productPage } from '../../../lib/productMetadata.js'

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

  it('rejects the whole section if a delivery value changed, but accepts independent edits and retries', async () => {
    const { token } = await app.loginAs('staff', ['edit_store_settings'])
    const save = (changes: object) => app.fetch('/api/admin/settings', {
      method: 'PATCH', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(changes),
    })
    const published = { cashOrderLimit: 5, deliveryFee: 3, freeDeliveryThreshold: 20, returnDays: 21 }
    assert.equal((await save(published)).status, 200)
    for (const [key, from, to] of [['cashOrderLimit', 100, 50], ['deliveryFee', 1, 2], ['freeDeliveryThreshold', null, 25], ['returnDays', 14, 30]] as const) {
      const result = await save({ [key]: to, deliveryFrom: { [key]: from }, shipping: { en: 'Not published' } })
      assert.equal(result.status, 409, key)
    }
    const edit = { cashOrderLimit: 50, freeDeliveryThreshold: null, deliveryFrom: { cashOrderLimit: 5, freeDeliveryThreshold: 20 } }
    assert.equal((await save({ ...edit, deliveryFrom: { cashOrderLimit: 5 } })).status, 400)
    const { data } = await (await app.fetch('/api/settings')).json() as { data: Record<string, unknown> }
    for (const [key, value] of Object.entries(published)) assert.equal(data[key], value)
    assert.deepEqual(data.shipping, { ar: '', en: '' })
    assert.equal((await save(edit)).status, 200)
    const retry = await save(edit)
    assert.equal(retry.status, 200)
    const saved = (await retry.json() as { data: Record<string, unknown> }).data
    assert.equal(saved.cashOrderLimit, 50)
    assert.strictEqual(saved.freeDeliveryThreshold, null)
    assert.equal(saved.returnDays, 21)
  })

  it('publishes an ordered list of bilingual searches and lets settings editors clear it', async () => {
    const read = async () => (await (await app.fetch('/api/settings')).json() as { data: { popularSearches: object[] } }).data.popularSearches
    const edit = async (token: string, to: unknown, from?: object[]) => app.fetch('/api/admin/settings', {
      method: 'PATCH', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ popularSearches: { from: from ?? await read(), to } }),
    })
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
    // A form that opened before a colleague added a term.
    const newer = [...terms, { ar: 'مسك', en: 'Musk' }]
    assert.equal((await edit(editor.token, newer, terms)).status, 200)
    assert.equal((await edit(editor.token, [terms[0]], terms)).status, 409)
    assert.deepEqual(await read(), newer)
    // The answer to a save was lost, so staff send it again.
    assert.equal((await edit(editor.token, newer, terms)).status, 200)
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

  it('refuses unfinished announcements and searches, and keeps older ones from shoppers without blocking other saves', async () => {
    const editor = await app.loginAs('staff', ['edit_store_settings'])
    const save = (changes: object) => app.fetch('/api/admin/settings', {
      method: 'PATCH', headers: { Authorization: `Bearer ${editor.token}` }, body: JSON.stringify(changes),
    })
    const read = async (token?: string) => (await (await app.fetch('/api/settings', token ? { headers: { Authorization: `Bearer ${token}` } } : {})).json() as
      { data: { announcement: { enabled: boolean; en: string }; popularSearches: object[] } }).data
    // Everything a shopper receives: the settings and the data inside a product page.
    const shopper = async () => JSON.stringify(await read()) + productPage('<div id="root"></div>', { slug: 'test-oud', lang: 'en', site: 'https://shop.test', path: '/products/test-oud' })
    const done = { ar: 'عود', en: 'Oud' }
    const { popularSearches: from } = await read(editor.token), searches = (to: object[]) => ({ popularSearches: { from, to } })
    // Brackets, and texts that shoppers would see as nothing: a right-to-left mark and a blank Braille cell.
    for (const bad of [{ announcement: { en: 'Delivery [unfinished]' } }, { announcement: { enabled: true, ar: '‏', en: 'Delivery' } },
      searches([done, { ar: 'عود', en: 'Oud [unfinished]' }]), searches([done, { ar: '⠀', en: 'Rose' }])]) {
      assert.equal((await save(bad)).status, 400, JSON.stringify(bad))
    }
    // Texts saved before this check.
    const store = (key: string, value: object) => app.db.prepare('UPDATE store_settings SET value = ? WHERE key = ?').run(JSON.stringify(value), key)
    for (const enabled of [true, false]) {
      store('announcement', { enabled, ar: 'توصيل [ناقص]', en: 'Delivery [unfinished]', link: '' })
      store('popularSearches', [done, { ar: 'ورد', en: 'Rose [unfinished]' }])
      // Settings stay cached until the next save reads them again.
      assert.equal((await save({ deliveryFee: 2 })).status, 200)
      assert.equal((await save({ announcement: { link: '/sale' } })).status, 200)
      const shown = await read()
      assert.equal(shown.announcement.enabled, false)
      assert.deepEqual(shown.popularSearches, [done])
      const seen = await shopper()
      assert.ok(seen.includes('served-product'))
      for (const unfinished of ['unfinished', 'ناقص']) assert.ok(!seen.includes(unfinished), `${unfinished}, enabled ${enabled}`)
      assert.equal((await read(editor.token)).announcement.en, 'Delivery [unfinished]')
    }
    // Staff can complete the older term.
    const { popularSearches: older } = await read(editor.token)
    assert.equal((await save({ popularSearches: { from: older, to: [done, { ar: 'ورد', en: 'Rose' }] } })).status, 200)
    assert.equal((await save({ announcement: { enabled: true } })).status, 400)
    assert.equal((await save({ announcement: { ar: 'توصيل اليوم', en: 'Delivery today', enabled: true } })).status, 200)
    assert.equal((await read()).announcement.enabled, true)
  })
})
