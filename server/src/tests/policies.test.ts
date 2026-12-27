import { after, before, it } from 'node:test'
import assert from 'node:assert/strict'
import { policyDescription, policyParts, policySlugs, type PolicyEditor, type PolicyPage, type PolicyProblem, type PolicySlug } from '../../lib/policies.js'
import { createFullTestApp, type TestApp } from './helpers.js'

let app: TestApp
let staff: { token: string; userId: number }, settings: typeof staff
before(async () => {
  app = await createFullTestApp()
  staff = await app.loginAs('staff', ['manage_pages_and_content'])
  settings = await app.loginAs('staff', ['edit_store_settings'])
})
after(() => app.server.close())

function request(path: string, body?: object, token = staff.token) {
  return app.fetch(`/api/admin${path}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}` }, body: body && JSON.stringify(body) })
}
async function data<T = PolicyEditor>(response: Promise<Response>): Promise<T> {
  const res = await response
  assert.equal(res.status, 200)
  return (await res.json() as { data: T }).data
}
const both = (html: string) => ({ ar: html, en: html })
const read = async (slug: PolicySlug) => (await data<PolicyEditor[]>(request('/policies'))).find(page => page.slug === slug)!
const shopper = (slug: PolicySlug) => data<PolicyPage>(app.fetch(`/api/policies/${slug}`))
async function save(slug: PolicySlug, action: 'draft' | 'publish', html: string) {
  return request(`/policies/${slug}/${action}`, { revision: (await read(slug)).revision, content: both(html) })
}
async function problem(slug: PolicySlug, html: string) {
  const res = await save(slug, 'publish', html)
  assert.equal(res.status, 422)
  return (await res.json() as { data?: PolicyProblem }).data
}

it('starts with the approved returns policy in public and every reviewed text as a private draft', async () => {
  const returns = await shopper('returns')
  assert.deepEqual(returns.live, ['returns'])
  assert.equal(returns.html?.en, '<p>Return sealed products in their original condition within <bdi>14</bdi> days of delivery. At the branch, we refund you using your original payment method unless you agree to another one.</p>')
  assert.ok(returns.html?.ar.includes('<bdi>١٤</bdi>'))
  for (const slug of ['shipping', 'privacy', 'terms'] as const) assert.equal((await shopper(slug)).html, null, slug)

  const list = await data<PolicyEditor[]>(request('/policies'))
  assert.deepEqual(list.map(page => page.slug), policySlugs)
  // Saving each draft unchanged also proves that the first text passes the tag check.
  for (const { slug, draft, revision } of list) {
    assert.ok(draft, slug)
    assert.deepEqual((await data(request(`/policies/${slug}/draft`, { revision, content: draft }))).draft, draft)
  }
  assert.equal((await app.fetch('/api/policies/refunds')).status, 404)
})

it('lists every heading, including one with a line break', () => {
  const html = '<h2>Where we\ndeliver</h2><p>We deliver to every area\nof Kuwait, from Jahra to Wafra.</p><h2>Fees</h2>'
  assert.deepEqual(policyParts(html).headings, [{ id: 'part-1', text: 'Where we\ndeliver' }, { id: 'part-2', text: 'Fees' }])
  assert.equal(policyDescription(html), 'We deliver to every area\nof Kuwait, from Jahra to Wafra.')
  assert.deepEqual(['<p> </p><p>Fees</p>', '<h2>Fees</h2><p> </p>', '<ul><li>Fees</li></ul>', '<p><bdi>\u200f</bdi></p>'].map(policyDescription), ['Fees', 'Fees', 'Fees', ''])
})

it('leaves the policy addresses free for campaign pages', async () => {
  const search = { title: both('Returns'), description: both('') }
  assert.equal((await request('/pages', { slug: 'returns', search })).status, 201)
  assert.ok((await shopper('returns')).html)
  assert.equal((await request('/pages/policy:returns')).status, 404)
})

it('refuses every tag and attribute outside the safe list', async () => {
  const unsafe = [
    '<script>alert(1)</script>', '<p onclick="x()">a</p>', '<p>a<img src="x" onerror="x()"></p>', '<h1>a</h1>', '<p style="color:red">a</p>',
    '<p><a href="javascript:alert(1)">a</a></p>', '<p><a href="//evil.test">a</a></p>', '<p><a href="http://plain.test">a</a></p>',
    '<p><a href="/returns" target="_blank">a</a></p>', '<p><a href="/a"b">a</a></p>', '<p><a href="tel:{phone}">a</a></p>', '<p><a href="https://">a</a></p>', '<p><a href="mailto:">a</a></p>', '<p><a href="/[link]">a</a></p>',
    '<p>a', 'a', '<ul></ul>', '<ul><li><p>a</p></li></ul>', '<p>a & b</p>', '<p>&#60;script&#62;</p>', `<p>${'a'.repeat(60_000)}</p>`,
  ]
  const { revision } = await read('shipping')
  for (const html of unsafe) {
    for (const action of ['draft', 'publish']) assert.equal((await request(`/policies/shipping/${action}`, { revision, content: both(html) })).status, 422, html.slice(0, 60))
  }
  assert.equal((await read('shipping')).revision, revision)
  const safe = '<h2>A &amp; B</h2><p><strong>Bold</strong> <a href="https://x.test/?a=1&amp;b=2"><strong>link</strong></a> <a href="mailto:a@b.test">mail</a></p><ul><li>One</li><li>Two</li></ul>'
  assert.equal((await save('shipping', 'draft', safe)).status, 200)
})

it('publishes only a finished page', async () => {
  assert.deepEqual(await problem('shipping', '<p> \u200f</p>'), { reason: 'empty' })
  assert.deepEqual(await problem('shipping', '<p>Write to [email]</p>'), { reason: 'gap' })
  assert.deepEqual(await problem('shipping', '<p>Pay <strong>{price}</strong></p>'), { reason: 'setting' })
  assert.deepEqual(await problem('shipping', '<p>{return<strong>Days}</strong></p>'), { reason: 'setting' })
  for (const address of ['/Shipping#fees', '/shipping/', '/shipp%69ng?a=1', '/./shipping', '/a/../SHIPPING']) {
    assert.deepEqual(await problem('returns', `<p>See <a href="${address}">Shipping</a></p>`), { reason: 'link', slug: 'shipping' }, address)
  }
  assert.equal((await shopper('shipping')).html, null)

  const page = await data(save('shipping', 'publish', '<p>{deliveryEstimate}, up to {cashOrderLimit} KWD. See <a href="/returns">Returns</a>, <a href="/shipping">this page</a> and <a href="/terms">Terms</a>.</p>'))
  assert.deepEqual([page.draft, page.publishedBy?.id], [null, staff.userId])
  assert.deepEqual((await shopper('shipping')).live, ['shipping', 'returns'])
  const log = app.db.prepare("SELECT admin_id, details FROM admin_audit WHERE action='publish_policy'").all()
  assert.deepEqual(log, [{ admin_id: staff.userId, details: JSON.stringify({ slug: 'shipping', revision: page.revision }) }])
})

const changeSettings = async (changes: object) => (await app.fetch('/api/admin/settings', {
  method: 'PATCH', headers: { Authorization: `Bearer ${settings.token}` }, body: JSON.stringify(changes),
})).status

it('shows the current store settings, as text', async () => {
  assert.equal(await changeSettings({ cashOrderLimit: 1250.5, deliveryEstimate: { en: 'Within <b>2</b> days & nights' } }), 200)
  const { html } = await shopper('shipping')
  assert.ok(html?.en.startsWith('<p><bdi>Within &lt;b&gt;2&lt;/b&gt; days &amp; nights</bdi>, up to <bdi>1,250.5</bdi> KWD.'), html?.en)
})

it('never shows a missing detail that comes from the store settings', async () => {
  const keys = ['deliveryEstimate', 'shipping', 'returns'] as const, old = { ar: 'غداً', en: 'Within [number] days' }
  for (const key of keys) {
    assert.equal(await changeSettings({ [key]: { en: old.en } }), 400, key)
    // An estimate that nobody can see is missing too. The other two texts are optional.
    for (const unseen of ['\u200f', '\u034f', '\ufe0f', '\u2800', '\u0007']) {
      assert.equal(await changeSettings({ [key]: { en: unseen } }), key === 'deliveryEstimate' ? 400 : 200, `${key} ${JSON.stringify(unseen)}`)
    }
    // A shop can hold such a value from before that check, and must still accept other changes.
    app.db.prepare('UPDATE store_settings SET value=? WHERE key=?').run(JSON.stringify(old), key)
  }
  assert.equal(await changeSettings({ returnDays: 14, deliveryEstimate: { ar: 'اليوم' } }), 200)
  const seen = async (token?: string) => {
    const all = await data<Record<typeof keys[number], object>>(app.fetch('/api/settings', token ? { headers: { Authorization: `Bearer ${token}` } } : {}))
    return keys.map(key => all[key])
  }
  // Only staff who can finish the text receive it.
  assert.deepEqual(await seen(settings.token), [{ ...old, ar: 'اليوم' }, old, old])
  for (const token of [undefined, staff.token]) assert.deepEqual(await seen(token), [{ ar: 'اليوم', en: '' }, { ar: 'غداً', en: '' }, { ar: 'غداً', en: '' }])
  // This page was published while the estimate was complete.
  assert.ok((await shopper('shipping')).html?.en.startsWith('<p><bdi></bdi>, up to'))
  assert.deepEqual(await problem('shipping', '<p>{deliveryEstimate}</p>'), { reason: 'estimate' })
  for (const unseen of ['\u034f', '\ufe0f', '\u2800']) {
    app.db.prepare("UPDATE store_settings SET value=? WHERE key='deliveryEstimate'").run(JSON.stringify({ ar: 'اليوم', en: unseen }))
    assert.equal(await changeSettings({ returnDays: 14 }), 200)
    assert.ok((await shopper('shipping')).html?.en.startsWith('<p><bdi></bdi>, up to'), JSON.stringify(unseen))
    assert.deepEqual(await problem('shipping', '<p>{deliveryEstimate}</p>'), { reason: 'estimate' }, JSON.stringify(unseen))
    assert.deepEqual(await problem('shipping', `<p>${unseen}</p>`), { reason: 'empty' }, JSON.stringify(unseen))
  }
  assert.equal(await changeSettings({ deliveryEstimate: { ar: 'غَدًا', en: 'Today' } }), 200)
  assert.equal((await save('shipping', 'publish', '<p>{deliveryEstimate}</p>')).status, 200)
})

it('keeps a draft private, and never overwrites a newer version', async () => {
  const before = await read('returns')
  const saved = await data(save('returns', 'draft', '<p>Secret plan</p>'))
  assert.deepEqual([saved.draft, saved.published, saved.updated?.id], [both('<p>Secret plan</p>'), before.published, staff.userId])
  assert.ok(!JSON.stringify(await shopper('returns')).includes('Secret'))
  for (const [action, body] of [['draft', { content: both('<p>Late</p>') }], ['publish', { content: both('<p>Late</p>') }], ['discard', {}]] as const) {
    assert.equal((await request(`/policies/returns/${action}`, { revision: before.revision, ...body })).status, 409, action)
  }
  const discarded = await data(request('/policies/returns/discard', { revision: saved.revision }))
  assert.deepEqual([discarded.draft, discarded.published], [null, before.published])
  // The first text of an unpublished page is its only copy.
  assert.equal((await request('/policies/privacy/discard', { revision: (await read('privacy')).revision })).status, 422)
  assert.ok((await read('privacy')).draft)
})

it('keeps every policy action behind the pages permission', async () => {
  const { revision } = await read('terms'), content = both('<p>Changed</p>')
  const actions: [string, object?][] = [['/policies'], ['/policies/terms/draft', { revision, content }],
    ['/policies/terms/publish', { revision, content }], ['/policies/terms/discard', { revision }]]
  for (const [path, body] of actions) {
    assert.equal((await request(path, body, settings.token)).status, 403, path)
    assert.equal((await app.fetch(`/api/admin${path}`, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body) })).status, 401, path)
  }
  assert.equal((await read('terms')).revision, revision)
})
