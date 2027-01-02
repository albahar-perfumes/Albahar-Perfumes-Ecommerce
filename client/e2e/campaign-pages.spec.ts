import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test'
import { originalSections, type HomeSection, type PageEditor, type PageSearch } from '../../server/lib/homepage'
import type { PolicyEditor, PolicyPage, PolicySlug } from '../../server/lib/policies'
import type { Permission } from '../src/lib/types'

const stamp = { id: 7, name_ar: 'ليلى', name_en: 'Laila', at: '2026-12-22T09:00:00Z' }
const home: PageEditor = { slug: 'home', kind: 'home', live: true, revision: 3, search: null, image: '/g1/horizon.webp',
  updated: null, publishedBy: stamp, draft: null, published: originalSections(), canRestore: false }

async function signIn(page: Page, permissions: Permission[]) {
  await page.addInitScript(grants => {
    if (!localStorage.getItem('locale')) localStorage.setItem('locale', JSON.stringify('en'))
    localStorage.setItem('cookie-consent:v1', 'rejected')
    localStorage.setItem('token', JSON.stringify('fixture-staff'))
    localStorage.setItem('user', JSON.stringify({ id: 7, role: 'staff', name_en: 'Laila', permissions: grants }))
  }, permissions)
}

/** Keeps the pages in memory and applies each change as the server does. */
async function pagesApi(page: Page, baseURL: string | undefined, pages: PageEditor[]) {
  const failures = new Map<string, number>(), held = new Map<string, Promise<void>>(), lost = new Set<string>()
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url())
    if (url.origin !== baseURL) return route.abort()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const respond = (data: unknown, status = 200) => route.fulfill({ status, json: { ok: status < 400, data, total: 0 } })
    const [, slug, action] = /^\/api\/admin\/(?:pages\/?|(?=homepage))([^/]*)\/?(.*)$/.exec(url.pathname) ?? []
    if (slug === undefined || (slug === 'homepage' && action === 'items')) return respond(action === 'items' ? { rows: [], reviews: [], reviewCount: 0 } : [])
    const failure = failures.get(action)
    if (failure && failures.delete(action)) return respond(undefined, failure)
    const body = request.method() === 'POST' ? request.postDataJSON() as { slug: string; revision: number; search: PageSearch; sections: HomeSection[] } : undefined
    if (!slug) {
      if (body && pages.some(p => p.slug === body.slug)) return respond(undefined, 409)
      if (body) pages.splice(1, 0, { ...home, kind: 'campaign', slug: body.slug, search: body.search, live: false, revision: 0, image: null, publishedBy: null, published: null })
      const answer = body ? pages[1] : pages
      if (body) await held.get('create')
      return respond(answer, body ? 201 : 200)
    }
    const index = pages.findIndex(p => p.slug === (slug === 'homepage' ? 'home' : slug)), current = pages[index]
    if (!current) return respond(undefined, 404)
    if (!body) return respond(current)
    if (body.revision !== current.revision) return respond(undefined, 409)
    const next = { ...current, revision: current.revision + 1 }
    if (action === 'search') next.search = body.search
    if (action === 'draft') Object.assign(next, { draft: body.sections, updated: stamp })
    if (action === 'publish') Object.assign(next, { published: body.sections, draft: null, updated: null, live: true, publishedBy: stamp })
    if (action === 'unpublish') Object.assign(next, { published: null, draft: current.published, updated: stamp, live: false, publishedBy: null })
    pages[index] = next
    await held.get(action)
    if (lost.delete(action)) return respond(undefined, 502)
    return respond(next)
  })
  return {
    failNext: (action: string, status: number) => failures.set(action, status),
    /** Applies the next change of this kind, but fails its answer. */
    loseNext: (action: string) => lost.add(action),
    /** Applies the next changes at once, but answers only after the returned function runs. */
    hold(action: string) {
      let release!: () => void
      held.set(action, new Promise(resolve => { release = () => { held.delete(action); resolve() } }))
      return release
    },
  }
}
const campaign = (slug: string, en: string): PageEditor => ({ ...home, kind: 'campaign', slug, search: { title: { ar: 'حملة', en }, description: { ar: '', en: '' } } })

test('staff create a campaign page, add a section, publish it and take it down', async ({ page, baseURL }) => {
  test.slow()
  const pages = [home]
  await signIn(page, ['manage_pages_and_content'])
  await pagesApi(page, baseURL, pages)
  await page.goto('/admin/pages')
  await page.getByRole('link', { name: 'Create campaign page' }).click()
  const link = page.getByLabel('Page link')
  await expect(link).toBeFocused()
  await link.fill('home')
  await expect(page.getByText('Another page uses this link.')).toBeVisible()
  await link.fill('Eid Gifts')
  await page.getByRole('button', { name: 'Create page' }).click()
  await expect(link).toHaveAttribute('aria-invalid', 'true')
  await expect(link).toBeFocused()
  await link.fill('eid-gifts')
  await page.getByLabel('Search title · English').fill('Eid gifts')
  await page.getByRole('button', { name: 'Create page' }).press('Enter')
  await expect(page.getByLabel('Search title · العربية')).toBeFocused()
  await page.getByLabel('Search title · العربية').fill('هدايا العيد')
  await page.getByRole('button', { name: 'Create page' }).click()
  await expect(page.getByRole('heading', { name: 'Eid gifts' })).toBeFocused()
  await expect(page.getByText('Page created.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Publish' })).toHaveCount(0)

  await page.getByRole('link', { name: 'Edit sections' }).click()
  await expect(page.getByText('This page has no sections yet.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'View published' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Add section' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Hero', exact: true }).click()
  // Campaign pages show photos only.
  await page.getByRole('button', { name: 'Images', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Original photo' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Video', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Preview', exact: true }).click()
  const preview = page.frameLocator('iframe[title="Page preview"]')
  await expect(preview.getByRole('heading', { name: 'Saffron Musk', level: 1 })).toBeVisible()
  await expect(preview.getByRole('heading', { name: 'The house collection' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Back to editor' }).click()
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(page.getByText('Page published in both languages.')).toBeVisible()

  await page.getByRole('link', { name: 'All pages' }).click()
  await page.getByRole('button', { name: 'Unpublish' }).press('Enter')
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.getByRole('group', { name: 'Unpublish "Eid gifts"?' }).getByRole('button', { name: 'Unpublish' }).click()
  await expect(page.getByText('Page unpublished.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Eid gifts' })).toBeFocused()
  expect([pages[1].live, pages[1].draft?.length]).toEqual([false, 1])
  await page.getByRole('button', { name: 'Publish', exact: true }).press('Enter')
  await expect(page.getByText('Page published in both languages.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Unpublish' })).toBeFocused()
  expect(pages[1].live).toBe(true)
})

test('search text saves for the homepage, survives a failed save and is not lost by accident', async ({ page, baseURL }) => {
  const pages = [home]
  await signIn(page, ['manage_pages_and_content'])
  const api = await pagesApi(page, baseURL, pages)
  await page.goto('/admin/pages')
  const title = page.getByLabel('Search title · English')
  await title.fill('Oud in Kuwait')
  await page.getByLabel('Search title · العربية').fill('العود في الكويت')
  api.failNext('search', 500)
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('alert')).toContainText('Could not confirm the change.')
  await expect(title).toHaveValue('Oud in Kuwait')
  await page.getByRole('link', { name: 'Edit sections' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  await expect(title).toHaveValue('Oud in Kuwait')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Search text saved.')).toBeVisible()
  expect(pages[0].search).toEqual({ title: { ar: 'العود في الكويت', en: 'Oud in Kuwait' }, description: { ar: '', en: '' } })
  await page.getByRole('link', { name: 'Edit sections' }).click()
  await expect(page.getByRole('heading', { name: 'Homepage editor' })).toBeVisible()
})

test('search text started from an older version cannot replace what someone else saved', async ({ page, baseURL }) => {
  // A link can be any word, including a name JavaScript objects already have.
  const pages = [home, campaign('constructor', 'Oud fest')]
  await signIn(page, ['manage_pages_and_content'])
  const api = await pagesApi(page, baseURL, pages)
  await page.goto('/admin/pages?page=constructor')
  const english = page.getByLabel('Search description (optional) · English')
  await english.fill('My text')
  const theirs = { ar: 'نص زميلي', en: '' }
  pages[1] = { ...pages[1], revision: 9, search: { ...pages[1].search!, description: theirs } }
  const save = page.getByRole('button', { name: 'Save', exact: true })
  await save.click()
  await expect(page.getByText('Another editor saved changes.')).toBeVisible()
  await expect(page.getByText('The page list has changed.')).toHaveCount(0)
  // Saving again must not send the old Arabic text with the new revision.
  await save.press('Enter')
  const reload = page.getByRole('button', { name: 'Reload' })
  await expect(reload).toBeFocused()
  expect(pages[1].search?.description).toEqual(theirs)
  await expect(english).toHaveValue('My text')
  await reload.press('Enter')
  await expect(page.getByLabel('Search description (optional) · العربية')).toHaveValue(theirs.ar)
  await english.fill('My text')
  // Going back to the earlier text while a save runs is an edit too.
  const release = api.hold('search')
  await save.click()
  await english.fill('')
  await page.getByRole('link', { name: 'Edit sections' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  release()
  await expect(page.getByText('Search text saved.')).toBeVisible()
  await expect(page.getByText('Unsaved changes', { exact: true })).toBeVisible()
  await expect(english).toHaveValue('')
  await save.click()
  await expect(page.getByText('No unsaved changes')).toBeVisible()
  expect(pages[1].search?.description).toEqual(theirs)

  // This save reaches the server, but its answer is lost. Then someone else puts the earlier text back.
  api.loseNext('search')
  await english.fill('Lost answer')
  await save.click()
  await expect(page.getByText('Could not confirm the change.')).toBeVisible()
  await expect(page.getByText('No unsaved changes')).toBeVisible()
  pages[1] = { ...pages[1], revision: 20, search: { ...pages[1].search!, description: theirs } }
  await english.fill('Lost answer, continued')
  await save.click()
  await expect(page.getByText('Another editor saved changes.')).toBeVisible()
  await save.press('Enter')
  expect(pages[1].search?.description).toEqual(theirs)
})

test('a late answer names its own page and does not move staff or change what they typed', async ({ page, baseURL }) => {
  const pages = [home, campaign('alpha', 'Alpha'), campaign('beta', 'Beta')]
  await signIn(page, ['manage_pages_and_content'])
  const api = await pagesApi(page, baseURL, pages)
  await page.goto('/admin/pages?page=alpha')
  let release = api.hold('unpublish')
  await page.getByRole('button', { name: 'Unpublish' }).click()
  await page.getByRole('group').getByRole('button', { name: 'Unpublish' }).click()
  await expect(page.getByRole('button', { name: 'Cancel' })).toHaveAttribute('aria-disabled', 'true')
  await page.getByRole('link', { name: 'Beta' }).click()
  await expect(page.getByRole('heading', { name: 'Beta' })).toBeVisible()
  const title = page.getByLabel('Search title · English')
  await title.fill('Beta offers')
  release()
  await expect(page.getByText('Alpha: Page unpublished.')).toBeVisible()
  await expect(title).toBeFocused()
  await page.getByRole('button', { name: 'Switch to Arabic' }).click()
  await expect(page.getByText('حملة: أُلغي نشر الصفحة.')).toBeVisible()
  await page.getByRole('button', { name: 'التبديل إلى الإنجليزية' }).click()

  await page.getByRole('link', { name: 'Create campaign page' }).click()
  const link = page.getByLabel('Page link')
  await link.fill('gamma')
  await title.fill('Gamma')
  await page.getByLabel('Search title · العربية').fill('جاما')
  release = api.hold('create')
  await page.getByRole('button', { name: 'Create page' }).click()
  await expect(link).toBeDisabled()
  await page.getByRole('link', { name: 'Beta' }).click()
  await expect(title).toHaveValue('Beta offers')
  release()
  await expect(page.getByText('Gamma: Page created.')).toBeVisible()
  await expect(page).toHaveURL(/page=beta$/)
  await expect(title).toHaveValue('Beta offers')
})

test('on a phone, staff move between the list and one page without losing their place', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, ['manage_pages_and_content'])
  await pagesApi(page, baseURL, [home, campaign('oud-fest', 'Oud fest')])
  await page.goto('/admin/pages')
  const row = page.getByRole('link', { name: 'Oud fest' })
  await expect(page.getByRole('heading', { name: 'Search results' })).toBeHidden()
  await row.press('Enter')
  await expect(page.getByRole('heading', { name: 'Oud fest' })).toBeFocused()
  await expect(row).toBeHidden()
  await page.goBack()
  await expect(row).toBeFocused()
})

test('staff without the pages permission see no page tools', async ({ page, baseURL }) => {
  await signIn(page, ['manage_reviews'])
  await pagesApi(page, baseURL, [home])
  const requests: string[] = []
  page.on('request', request => { if (/\/api\/admin\/(pages|policies)/.test(request.url())) requests.push(request.url()) })
  await page.goto('/admin/reviews')
  await expect(page.getByRole('link', { name: 'Reviews' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Pages', exact: true })).toHaveCount(0)
  for (const path of ['/admin/pages', '/admin/pages/oud-fest', '/admin/policies/terms']) {
    await page.goto(path)
    await expect(page.getByRole('alert')).toContainText('Ask the owner for permission.')
  }
  expect(requests).toEqual([])
})

type Sent = { action: string; revision: number; content?: { ar: string; en: string } }
const shopSettings = { deliveryFee: 3, cashOrderLimit: 100, returnDays: 14, phone: '+965 2200 1100', popularSearches: [], announcement: { enabled: false },
  deliveryEstimate: { ar: 'خلال ٢٤ ساعة', en: 'Within 24 hours' } }
const policy = (slug: PolicySlug, draft: PolicyEditor['draft'], published: PolicyEditor['published'] = null): PolicyEditor =>
  ({ slug, revision: 0, draft, published, updated: null, publishedBy: null })

async function policiesApi(page: Page, baseURL: string | undefined, policies: PolicyEditor[]) {
  await pagesApi(page, baseURL, [home])
  const sent: Sent[] = [], answers: { status?: number; data?: unknown; saved?: boolean; wait?: Promise<void> }[] = []
  await page.route(url => url.pathname === '/api/settings', route => route.fulfill({ json: { ok: true, data: shopSettings } }))
  await page.route(url => url.pathname.startsWith('/api/admin/policies'), async route => {
    const [, slug, action] = /policies\/(\w+)\/(\w+)$/.exec(route.request().url()) ?? []
    if (!slug) return route.fulfill({ json: { ok: true, data: policies } })
    const body = route.request().postDataJSON() as Omit<Sent, 'action'>, index = policies.findIndex(p => p.slug === slug), answer = answers.shift()
    sent.push({ action, ...body })
    if (!answer?.status || answer.saved) policies[index] = { ...policies[index], revision: body.revision + 1, draft: action === 'draft' ? body.content! : null,
      updated: action === 'draft' ? stamp : null, ...(action === 'publish' && { published: body.content, publishedBy: { ...stamp, at: new Date().toISOString() } }) }
    await answer?.wait
    await route.fulfill(answer?.status ? { status: answer.status, json: { ok: false, data: answer.data } } : { json: { ok: true, data: policies[index] } })
  })
  return { sent, answers }
}

test('staff fill in the missing details of a policy, then preview, save and publish it', async ({ page, baseURL }) => {
  await signIn(page, ['manage_pages_and_content'])
  const { sent } = await policiesApi(page, baseURL, [policy('terms', {
    ar: '<h2>من نحن</h2><p>تدير هذا الموقع [اسم الشركة].</p>', en: '<h2>Who we are</h2><p>[<strong>company</strong> name] runs this site. Call {phone}.</p>',
  })])
  await page.goto('/admin/pages')
  await page.getByRole('link', { name: 'Terms and conditions' }).click()
  await expect(page.getByText('Customers see the current terms until you publish this page.')).toBeVisible()
  await page.getByRole('link', { name: 'Edit text' }).click()
  const english = page.getByRole('textbox', { name: 'Terms and conditions, English' }), arabic = page.getByRole('textbox', { name: 'Terms and conditions, العربية' })
  const publish = page.getByRole('button', { name: 'Publish', exact: true }), next = page.getByRole('button', { name: 'Select text in brackets' })
  await expect(english).toContainText('Call +965 2200 1100.')
  await expect(publish).toHaveAttribute('aria-disabled', 'true')
  await next.click()
  await expect(english).toBeFocused()
  await page.keyboard.type('AlBahar')
  await expect(publish).toHaveAttribute('aria-disabled', 'true')
  await next.click()
  await expect(arabic).toBeFocused()
  await page.keyboard.type('البحر')
  await expect(next).toHaveCount(0)

  await page.getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Who we are' })).toBeVisible()
  await expect(page.getByRole('paragraph').filter({ hasText: 'AlBahar runs this site. Call +965 2200 1100.' })).toBeVisible()
  expect(sent).toEqual([])
  await page.getByRole('button', { name: 'Back to editor' }).click()
  await expect(page.getByRole('button', { name: 'Preview', exact: true })).toBeFocused()
  await page.keyboard.press('ControlOrMeta+s')
  await expect(page.getByText('Draft saved.')).toBeVisible()
  await publish.click()
  await page.getByRole('dialog').getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(page.getByText('Page published in both languages.')).toBeVisible()
  expect(sent.map(({ action, revision }) => [action, revision])).toEqual([['draft', 0], ['publish', 1]])
  expect(sent[1].content?.ar).toBe('<h2>من نحن</h2><p>تدير هذا الموقع البحر.</p>')
  // Browsers differ on whether typing over bold text stays bold.
  expect(sent[1].content?.en.replace(/<\/?strong>/g, '')).toBe('<h2>Who we are</h2><p>AlBahar runs this site. Call {phone}.</p>')
})

async function openPolicyText(page: Page, baseURL: string | undefined, en: string) {
  await signIn(page, ['manage_pages_and_content'])
  const { sent } = await policiesApi(page, baseURL, [policy('shipping', { ar: '<p>نص</p>', en })])
  await page.goto('/admin/policies/shipping')
  const sheet = page.getByRole('textbox', { name: 'Shipping, English' }), dialog = page.getByRole('dialog')
  const tool = (name: string) => page.getByRole('button', { name, exact: true })
  const saved = async () => {
    await tool('Save draft').click()
    // The button is also disabled while the draft is on its way.
    await expect(page.getByText('Draft saved.')).toBeVisible()
    // Most browsers move the focus to a clicked button.
    await sheet.focus()
    return sent.at(-1)?.content?.en
  }
  await sheet.click()
  return { sheet, dialog, tool, saved }
}

test('the policy toolbar produces only the formatting that the page allows', async ({ page, baseURL }) => {
  const { dialog, tool, saved } = await openPolicyText(page, baseURL, '<p>Start</p>')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('One')
  await tool('Bulleted list').click()
  await page.keyboard.press('Enter')
  await page.keyboard.type('Two')
  expect(await saved()).toBe('<ul><li>One</li><li>Two</li></ul>')
  await page.keyboard.press('ControlOrMeta+a')
  await tool('Bulleted list').click()
  expect(await saved()).toBe('<p>One</p><p>Two</p>')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Fees')
  await tool('Heading').click()
  await expect(tool('Heading')).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await tool('Paragraph').click()
  await page.keyboard.type('Order by ')
  await tool('Bold').click()
  await page.keyboard.type('noon')
  await tool('Bold').click()
  await page.keyboard.type(' & pay up to ')
  await page.getByRole('button', { name: 'Insert from Store settings' }).click()
  await dialog.getByRole('button', { name: /Cash order limit/ }).click()
  await page.keyboard.type(' KD.')
  expect(await saved()).toBe('<h2>Fees</h2><p>Order by <strong>noon</strong> &amp; pay up to {cashOrderLimit} KD.</p>')
})

test('policy links and pasted text keep only the formatting that the page allows', async ({ page, baseURL }) => {
  const { sheet, dialog, tool, saved } = await openPolicyText(page, baseURL, '<h2>Fees</h2><p>Order by <strong>noon</strong> &amp; pay up to {cashOrderLimit} KD.</p>')
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(' ')
  await tool('Insert link').click()
  await dialog.getByLabel('Link text').fill('Ask us')
  await dialog.getByLabel('Web address, email or phone number').fill('javascript:alert(1)')
  await dialog.getByRole('button', { name: 'Insert link' }).click()
  await expect(dialog.getByLabel('Web address, email or phone number')).toBeFocused()
  await dialog.getByLabel('Web address, email or phone number').fill('/contact')
  await dialog.getByRole('button', { name: 'Insert link' }).click()
  await expect(dialog).toBeHidden()
  const typed = '<h2>Fees</h2><p>Order by <strong>noon</strong> &amp; pay up to {cashOrderLimit} KD. <a href="/contact">Ask us</a></p>'
  expect(await saved()).toBe(typed)
  await tool('Undo').click()
  await expect(sheet).not.toContainText('Ask us')
  await expect(sheet.locator('p')).toContainText('noon & pay up to 100 KD.')
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(sheet.getByRole('link', { name: 'Ask us' })).toBeVisible()
  await expect(tool('Save draft')).toHaveAttribute('aria-disabled', 'true')

  await sheet.evaluate(node => {
    const html = `<style>p{}</style><h1 style="color:red">Areas</h1><p class="x" onclick="alert(1)"><span style="font-weight:700">All</span> of <i>Kuwait</i><script>alert(1)</script></p>
      <ol><li>City &lt;b&gt;</li><li><a href="javascript:alert(1)">Farms</a></li></ol><img src="x" onerror="alert(1)"><table><tr><td>Fee</td><td>3</td></tr></table>`
    node.focus()
    getSelection()!.selectAllChildren(node)
    getSelection()!.collapseToEnd()
    // Browsers differ on whether a test may fill the clipboard, so give the event its data directly.
    const event = new Event('paste', { bubbles: true, cancelable: true })
    node.dispatchEvent(Object.assign(event, { clipboardData: { getData: (type: string) => type === 'text/html' ? html : '' } }))
  })
  expect(await saved()).toBe(`${typed}<h2>Areas</h2><p><strong>All</strong> of Kuwait</p><ul><li>City &lt;b&gt;</li><li>Farms</li></ul><p>Fee</p><p>3</p>`)
})

test('a policy edit survives a refused, lost or conflicting save', async ({ page, baseURL }) => {
  await signIn(page, ['manage_pages_and_content'])
  const policies = [policy('shipping', null, { ar: '<p>أ</p>', en: '<p>A</p>' })]
  const { sent, answers } = await policiesApi(page, baseURL, policies)
  await page.goto('/admin/policies/shipping')
  const sheet = page.getByRole('textbox', { name: 'Shipping, English' }), save = page.getByRole('button', { name: 'Save draft' })
  const publish = page.getByRole('button', { name: 'Publish', exact: true }), dialog = page.getByRole('dialog')
  await sheet.fill('My text')
  const linked = page.getByText('The linked page "Returns" is unpublished.')
  answers.push({ status: 422, data: { reason: 'link', slug: 'returns' } })
  await publish.click()
  await dialog.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(linked).toBeVisible()
  await expect(publish).not.toHaveAttribute('aria-disabled')
  // A late answer says nothing about the text that replaced it.
  let release!: () => void
  answers.push({ status: 422, data: { reason: 'link', slug: 'returns' }, wait: new Promise(resolve => { release = resolve }) })
  await publish.click()
  await dialog.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(page.getByText('Saving...')).toBeVisible()
  await sheet.fill('My newer text')
  release()
  await expect(publish).not.toHaveAttribute('aria-disabled')
  await expect(linked).toHaveCount(0)
  await sheet.fill('My text')
  await page.getByRole('link', { name: 'All pages' }).click()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(sheet).toHaveText('My text')
  answers.push({ status: 502, saved: true })
  await save.click()
  await expect(page.getByText('Draft saved.')).toBeVisible()
  await sheet.fill('More text')
  policies[0] = { ...policies[0], revision: 9, draft: { ar: '<p>أ</p>', en: '<p>Theirs</p>' } }
  answers.push({ status: 409 })
  await save.click()
  await expect(page.getByText('Another editor saved changes.')).toBeVisible()
  await expect(sheet).toHaveText('More text')
  await expect(save).toHaveAttribute('aria-disabled', 'true')
  await page.getByRole('button', { name: 'Reload' }).click()
  await dialog.getByRole('button', { name: 'Reload' }).click()
  await expect(sheet).toHaveText('Theirs')
  await page.getByRole('button', { name: 'Discard' }).click()
  await dialog.getByRole('button', { name: 'Discard' }).click()
  await expect(sheet).toHaveText('A')
  expect(sent.at(-1)).toEqual({ action: 'discard', revision: 9 })
})

test('a policy edit survives an ended sign-in, but never replaces a newer version', async ({ page, baseURL }) => {
  test.slow()
  const errors: string[] = []
  // WebKit also reports requests that a navigation cancels.
  page.on('pageerror', error => { if (!error.message.includes('access control checks')) errors.push(error.message) })
  await signIn(page, ['manage_pages_and_content'])
  const policies = [policy('shipping', { ar: '<p>أ</p>', en: '<p>Draft</p>' }, { ar: '<p>أ</p>', en: '<p>Public</p>' }), policy('returns', { ar: '<p>أ</p>', en: '<p>Safe</p>' })]
  const { answers } = await policiesApi(page, baseURL, policies)
  // Signing out opens the shop in a new document, which is slow to load without a build.
  const signedOut = () => expect(page.getByRole('heading', { name: 'Log In' })).toBeVisible({ timeout: 20000 })
  const sheet = page.getByRole('textbox', { name: 'Shipping, English' }), save = page.getByRole('button', { name: 'Save draft' }), dialog = page.getByRole('dialog')
  const type = async (text: string) => { await sheet.focus(); await page.keyboard.press('ControlOrMeta+End'); await page.keyboard.type(text) }

  await page.goto('/admin/policies/shipping')
  await type(' to recover')
  answers.push({ status: 401 })
  await save.click()
  await signedOut()
  // Someone else who signs in on this tab sees only what is on the server.
  await page.addInitScript(() => { if (sessionStorage.getItem('someone-else')) localStorage.setItem('user', localStorage.getItem('user')!.replace('"id":7', '"id":8')) })
  await page.evaluate(() => { sessionStorage.setItem('someone-else', 'yes') })
  await page.goto('/admin/policies/shipping')
  await expect(sheet).toHaveText('Draft')
  // The kept text goes through the same tag check as the server's.
  await page.evaluate(() => {
    sessionStorage.setItem('policy-text:7:returns', JSON.stringify({ revision: 0, content: { ar: '<p>A</p>', en: '<p>Unsafe<img src="x"></p>' } }))
    sessionStorage.removeItem('someone-else')
  })
  await page.goto('/admin/policies/returns')
  await expect(page.getByRole('textbox', { name: 'Returns, English' })).toHaveText('Safe')
  await page.goto('/admin/policies/shipping')
  await expect(sheet).toHaveText('Draft to recover')
  // Leaving through the browser's own question is a decision too.
  await type(' and leave')
  await page.goto('/admin/pages')
  await page.goto('/admin/policies/shipping')
  await expect(sheet).toHaveText('Draft')

  // Someone else saves during the first interruption. The second one must not hide the conflict.
  await type(' twice')
  answers.push({ status: 401 })
  await save.click()
  await signedOut()
  policies[0] = { ...policies[0], revision: 5, draft: { ar: '<p>أ</p>', en: '<p>Theirs</p>' } }
  for (const again of [true, false]) {
    await page.goto('/admin/policies/shipping')
    await expect(sheet).toHaveText('Draft twice')
    await expect(page.getByText('Another editor saved changes.')).toBeVisible()
    await expect(save).toHaveAttribute('aria-disabled', 'true')
    if (!again) break
    await page.route(url => url.pathname === '/api/settings', route => route.fulfill({ status: 401, json: { ok: false } }), { times: 1 })
    await page.evaluate(() => { window.dispatchEvent(new Event('focus')) })
    await signedOut()
  }
  await page.getByRole('button', { name: 'Reload' }).click()
  await dialog.getByRole('button', { name: 'Reload' }).click()
  await expect(sheet).toHaveText('Theirs')
  expect(errors).toEqual([])
})

test('a policy edit survives a slow save and a slow discard', async ({ page, baseURL }) => {
  test.slow()
  await signIn(page, ['manage_pages_and_content'])
  const { sent, answers } = await policiesApi(page, baseURL, [policy('shipping', { ar: '<p>أ</p>', en: '<p>Draft</p>' }, { ar: '<p>أ</p>', en: '<p>Public</p>' })])
  const sheet = page.getByRole('textbox', { name: 'Shipping, English' }), save = page.getByRole('button', { name: 'Save draft' }), dialog = page.getByRole('dialog')
  const hold = (answer: object = {}) => {
    let release!: () => void
    answers.push({ ...answer, wait: new Promise(resolve => { release = resolve }) })
    return release
  }
  const type = async (text: string) => { await sheet.focus(); await page.keyboard.press('ControlOrMeta+End'); await page.keyboard.type(text) }

  await page.goto('/admin/policies/shipping')
  await type(' to save')
  let release = hold()
  await save.click()
  await expect(page.getByText('Saving...')).toBeVisible()
  await type(' again')
  release()
  await expect(page.getByText('Saving...')).toBeHidden()
  await expect(save).not.toHaveAttribute('aria-disabled')
  await page.keyboard.press('ControlOrMeta+s')
  await expect(page.getByText('Draft saved.')).toBeVisible()
  await page.keyboard.type(' later')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(sheet).toHaveText(sent.at(-1)!.content!.en.replace(/<[^>]*>/g, ''))

  // The page looks unchanged here, but the save on its way holds the text that staff took back.
  await type(' extra')
  release = hold()
  await save.click()
  await expect(page.getByText('Saving...')).toBeVisible()
  await sheet.focus()
  await page.keyboard.press('ControlOrMeta+z')
  await page.getByRole('link', { name: 'All pages' }).click()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  release()
  await expect(save).not.toHaveAttribute('aria-disabled')
  await save.click()
  await expect(page.getByText('Draft saved.')).toBeVisible()

  for (const lost of [false, true]) {
    release = hold(lost ? { status: 502, saved: true } : {})
    await page.getByRole('button', { name: 'Discard' }).click()
    await dialog.getByRole('button', { name: 'Discard' }).click()
    await expect(page.getByText('Saving...')).toBeVisible()
    await type(' and more')
    release()
    await expect(page.getByText('Unsaved changes')).toBeVisible()
    await expect(save).not.toHaveAttribute('aria-disabled')
    await expect(sheet).toContainText('and more')
    await save.click()
    await expect(page.getByText('Draft saved.')).toBeVisible()
  }
})

test('staff can see the line they edit, and preview the language they edit', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, ['manage_pages_and_content'])
  const long = `<h2>First</h2>${'<p>Sample text</p>'.repeat(60)}`
  await policiesApi(page, baseURL, [policy('shipping', { ar: long, en: long })])
  await page.goto('/admin/policies/shipping')
  await page.getByRole('button', { name: 'العربية', exact: true }).click()
  const sheet = page.getByRole('textbox', { name: 'Shipping, العربية' })
  await sheet.focus()
  for (const [key, line] of [['End', sheet.locator('p').last()], ['Home', sheet.locator('h2')]] as const) {
    await page.keyboard.press(`ControlOrMeta+${key}`)
    await page.keyboard.type('س')
    for (const online of [true, false, true]) {
      await page.evaluate(online => {
        Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online })
        window.dispatchEvent(new Event(online ? 'online' : 'offline'))
      }, online)
      await expect(page.getByText('Offline.')).toHaveCount(online ? 0 : 1)
      await expect.poll(() => line.evaluate(node => {
        const { top, bottom } = node.getBoundingClientRect()
        return top >= document.querySelector('.pe-tools')!.getBoundingClientRect().bottom && bottom <= document.querySelector('.he-publish')!.getBoundingClientRect().top
      })).toBe(true)
    }
  }
  await page.getByRole('button', { name: 'Preview', exact: true }).press('Enter')
  await expect(page.getByRole('button', { name: 'Back to editor' })).toBeFocused()
  await expect(page.getByRole('heading', { level: 1, name: 'الشحن والتوصيل' })).toBeVisible()
})

for (const lang of ['en', 'ar']) for (const [width, height, scale] of [[390, 844, 100], [320, 720, 200], [320, 568, 200]]) {
  test(`the policy line that staff edit stays in view when the connection drops and returns, in ${lang} at ${width} x ${height}`, async ({ page, context, baseURL }) => {
    await page.setViewportSize({ width, height })
    await page.addInitScript(lang => localStorage.setItem('locale', JSON.stringify(lang)), lang)
    await signIn(page, ['manage_pages_and_content'])
    const long = '<p>Sample text</p>'.repeat(60)
    await policiesApi(page, baseURL, [policy('shipping', { ar: long.replaceAll('Sample text', 'نص تجريبي'), en: long })])
    const sheet = page.locator(`.pe-sheet[lang=${lang}]`)
    /** Where the line with the cursor is, and whether staff can see all of it. */
    const line = () => page.evaluate(() => {
      const element = getSelection()!.focusNode!.parentElement!, { left, right, top, bottom } = element.getBoundingClientRect()
      return { top, seen: [top + 2, bottom - 2].every(y => document.elementFromPoint((left + right) / 2, y) === element) }
    })
    for (const from of [300, 0]) {
      await page.goto('/admin/policies/shipping')
      await page.addStyleTag({ content: `html { font-size: ${scale}% !important }` })
      await expect(sheet).toBeVisible()
      // WebKit asks for the Arabic font only after it draws the text, and the font moves the text.
      await page.evaluate(async () => {
        const drawn = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
        await drawn()
        await document.fonts.ready
        await drawn()
      })
      await page.evaluate(from => scrollTo({ top: from, behavior: 'instant' }), from)
      await expect.poll(() => page.evaluate(() => scrollY)).toBe(from)
      // The cursor goes in the lowest line that is fully on the screen.
      await sheet.evaluate((sheet: HTMLElement) => {
        const bar = document.querySelector('.he-publish')!, end = getComputedStyle(bar).position === 'fixed' ? bar.getBoundingClientRect().top : innerHeight
        const line = [...sheet.children].filter(line => line.getBoundingClientRect().bottom <= end).at(-1)!
        sheet.focus({ preventScroll: true })
        getSelection()!.collapse(line.firstChild, 2)
      })
      const before = await line()
      expect(before.seen).toBe(true)
      for (const offline of [true, false]) {
        await context.setOffline(offline)
        await expect(page.getByRole('status').filter({ hasText: offline ? /^(Offline|لا يوجد اتصال)\./ : /^(Back online|عاد الاتصال)\./ })).toBeVisible({ timeout: 15000 })
        await expect.poll(async () => (await line()).seen).toBe(true)
        if (from) expect(Math.abs((await line()).top - before.top)).toBeLessThanOrEqual(1)
        await expect(sheet).toBeFocused()
      }
    }
    await page.keyboard.type('x')
    await expect.poll(async () => (await line()).seen).toBe(true)
  })
}

test('the page stays where staff scrolled when "Update ready" replaces "Back online", and shows their line after they rotate the phone', async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, ['manage_pages_and_content'])
  const long = '<p>Sample text</p>'.repeat(60)
  await policiesApi(page, baseURL, [policy('shipping', { ar: long, en: long })])
  await page.goto('/admin/policies/shipping?lang=en')
  const line = page.locator('.pe-sheet[lang=en] p').nth(20), notice = page.getByRole('status')
  await line.click()
  await context.setOffline(true)
  await expect(notice.filter({ hasText: 'Offline.' })).toBeVisible()
  await context.setOffline(false)
  await expect(notice.filter({ hasText: 'Back online.' })).toBeVisible({ timeout: 15000 })
  // Staff read on until the line with the cursor is behind the message.
  await line.evaluate(line => scrollBy({ top: line.getBoundingClientRect().top - 10, behavior: 'instant' }))
  const top = () => line.evaluate(line => Math.round(line.getBoundingClientRect().top))
  const before = await top()
  expect(before).toBeLessThan(20)
  await page.route('**/admin', route => route.fulfill({ contentType: 'text/html', body: '<script type="module" crossorigin src="/assets/index-next.js"></script>' }))
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(notice.filter({ hasText: 'Update ready.' })).toBeVisible()
  // The message is handled after the browser's next layout.
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  expect(await top()).toBe(before)

  // In portrait the toolbar sticks to the top of the screen, where the line was.
  await page.setViewportSize({ width: 844, height: 390 })
  await line.evaluate(line => scrollBy({ top: line.getBoundingClientRect().top - 90, behavior: 'instant' }))
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => line.evaluate(line => {
    const { left, right, top } = line.getBoundingClientRect()
    return document.elementFromPoint((left + right) / 2, top + 2) === line
  })).toBe(true)
})

// The server refuses a change to an older version with 409. A lost answer says nothing about what happened.
for (const status of [409, 502]) test(`a policy change that the server answers with ${status} never hides a colleague's work`, async ({ page, baseURL }) => {
  await signIn(page, ['manage_pages_and_content'])
  const text = (en: string) => ({ ar: '<p>أ</p>', en: `<p>${en}</p>` })
  const policies = [policy('shipping', text('Draft'), text('Public'))]
  const { sent, answers } = await policiesApi(page, baseURL, policies)
  const sheet = page.getByRole('textbox', { name: 'Shipping, English' }), dialog = page.getByRole('dialog')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const conflict = page.getByText('Another editor saved changes.')

  // The colleague saves a draft while the published text already matches this one.
  await page.goto('/admin/policies/shipping')
  await sheet.fill('Public')
  policies[0] = { ...policies[0], revision: 1, draft: text('Theirs') }
  answers.push({ status })
  await button('Publish').click()
  await dialog.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(conflict).toBeVisible()
  await expect(button('Publish')).toHaveAttribute('aria-disabled', 'true')
  await button('Reload').click()
  await dialog.getByRole('button', { name: 'Reload' }).click()
  await expect(sheet).toHaveText('Theirs')

  // The colleague publishes, which also removes the draft, while this editor discards it.
  let release!: () => void
  answers.push({ status, wait: new Promise(resolve => { release = resolve }) })
  await button('Discard').click()
  await dialog.getByRole('button', { name: 'Discard' }).click()
  await expect(page.getByText('Saving...')).toBeVisible()
  policies[0] = policy('shipping', null, text('Their page'))
  policies[0].revision = 2
  await sheet.fill('Typed meanwhile')
  release()
  await expect(conflict).toBeVisible()
  await expect(sheet).toHaveText('Typed meanwhile')
  for (const name of ['Publish', 'Save draft']) await expect(button(name)).toHaveAttribute('aria-disabled', 'true')
  expect(sent.map(({ action, revision }) => [action, revision])).toEqual([['publish', 0], ['discard', 1]])
})

const policyList = (url: URL) => url.pathname === '/api/admin/policies'
async function changePolicy(page: Page, name: string) {
  await page.getByRole('button', { name, exact: true }).click()
  if (name !== 'Save draft') await page.getByRole('dialog').getByRole('button', { name, exact: true }).click()
}

for (const [name, done] of [['Save draft', 'Draft saved.'], ['Publish', 'Page published in both languages.'], ['Discard', 'Draft discarded.']]) {
  test(`staff can try again after they lose the answer to their own policy change: ${name}`, async ({ page, baseURL }) => {
    await signIn(page, ['manage_pages_and_content'])
    const text = (en: string) => ({ ar: '<p>أ</p>', en: `<p>${en}</p>` })
    const { answers } = await policiesApi(page, baseURL, [policy('shipping', text('Draft'), text('Public'))])
    await page.goto('/admin/policies/shipping')
    await page.getByRole('textbox', { name: 'Shipping, English' }).fill('Mine')
    await page.route(policyList, route => route.fulfill({ status: 503, json: { ok: false } }))
    answers.push({ status: 502, saved: true }, { status: 409 })
    await changePolicy(page, name)
    await expect(page.getByText('Could not confirm the change.')).toBeVisible()
    await page.unroute(policyList)
    await changePolicy(page, name)
    await expect(page.getByText(done)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Reload' })).toHaveCount(0)
  })
}

// The texts match what this editor sent, so only the server's record of who wrote them tells the two apart.
const colleague = { id: 8, name_ar: 'نورة', name_en: 'Noura', at: '2026-12-23T09:00:00Z' }
const words = (en: string) => ({ ar: '<p>أ</p>', en: `<p>${en}</p>` })
const sameTexts: [title: string, button: string, typed: string, theirs: Partial<PolicyEditor>][] = [
  ['saves the same draft', 'Save draft', 'Same', { draft: words('Same'), updated: colleague }],
  ['publishes the same text', 'Publish', 'Same', { draft: null, published: words('Same'), publishedBy: colleague }],
  ['discards the draft, which leaves the same text public', 'Publish', 'Public', { draft: null }],
  ['publishes the public text again', 'Discard', 'Mine', { draft: null, publishedBy: colleague }],
]
for (const [title, button, typed, theirs] of sameTexts) test(`a lost answer never passes off a colleague's change as this editor's: a colleague ${title}`, async ({ page, baseURL }) => {
  await signIn(page, ['manage_pages_and_content'])
  const start = { ...policy('shipping', words('Draft'), words('Public')), updated: stamp, publishedBy: stamp }, policies = [start]
  const { sent, answers } = await policiesApi(page, baseURL, policies)
  const sheet = page.getByRole('textbox', { name: 'Shipping, English' })
  const refused = async () => {
    await expect(page.getByText('Another editor saved changes.')).toBeVisible()
    await expect(sheet).toHaveText(typed)
    for (const name of ['Save draft', 'Publish']) await expect(page.getByRole('button', { name, exact: true })).toHaveAttribute('aria-disabled', 'true')
  }

  // The first request never arrives, and the editor cannot check. The retry is refused.
  await page.goto('/admin/policies/shipping')
  await sheet.fill(typed)
  await page.route(policyList, route => route.fulfill({ status: 503, json: { ok: false } }))
  answers.push({ status: 502 }, { status: 409 })
  await changePolicy(page, button)
  await expect(page.getByText('Could not confirm the change.')).toBeVisible()
  await page.unroute(policyList)
  policies[0] = { ...start, ...theirs, revision: 1 }
  await changePolicy(page, button)
  await refused()

  // The colleague is first, and the refusal itself is lost.
  policies[0] = { ...start, revision: 5 }
  await page.getByRole('button', { name: 'Reload' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Reload' }).click()
  await expect(sheet).toHaveText('Draft')
  await sheet.fill(typed)
  policies[0] = { ...start, ...theirs, revision: 6 }
  answers.push({ status: 502 })
  await changePolicy(page, button)
  await refused()
  expect(sent.map(({ revision }) => revision)).toEqual([0, 0, 5])
})

test('staff cannot save an unfinished policy setting, and an older one does not block other changes', async ({ page, baseURL }) => {
  await signIn(page, ['edit_store_settings'])
  await pagesApi(page, baseURL, [])
  const saved: object[] = [], both = (text: string) => ({ ar: text, en: text })
  const data = { ...shopSettings, shipping: both(''), returns: both(''), deliveryEstimate: { ar: '\u200f', en: 'Within [number] days' } }
  await page.route(url => url.pathname === '/api/settings', route => route.fulfill({ json: { ok: true, data } }))
  await page.route(url => url.pathname === '/api/admin/settings', route => {
    saved.push(route.request().postDataJSON() as object)
    return route.fulfill({ json: { ok: true, data } })
  })
  await page.goto('/admin/settings')
  const save = page.getByRole('button', { name: 'Save section' }), shipping = page.getByRole('textbox', { name: 'Shipping (EN)' })
  await expect(page.getByRole('textbox', { name: 'English', exact: true })).toHaveValue('Within [number] days')
  await page.getByRole('spinbutton', { name: 'Return window' }).fill('30')
  await save.click()
  await expect(page.getByText('Settings saved')).toBeVisible()
  await shipping.fill('Within [number] days')
  await save.click()
  await expect(shipping).toBeFocused()
  expect(await shipping.evaluate((field: HTMLTextAreaElement) => field.validationMessage)).toContain('[square brackets]')
  await shipping.fill('Within 2 days')
  await save.click()
  await expect(page.getByText('Settings saved')).toBeVisible()
  const arabic = page.getByRole('textbox', { name: 'Arabic', exact: true })
  for (const unseen of ['\u200f\u200f', '\u034f', '\ufe0f', '\u2800', '\u0085']) {
    await arabic.fill(unseen)
    expect(await arabic.evaluate((field: HTMLInputElement) => field.validity.patternMismatch), JSON.stringify(unseen)).toBe(true)
  }
  await save.click()
  await expect(arabic).toBeFocused()
  expect(saved).toEqual([{ returnDays: 30, deliveryFrom: { returnDays: 14 } }, { shipping: { en: 'Within 2 days' } }])
  await arabic.fill('غَدًا\u2028صباحًا')
  await save.click()
  await expect.poll(() => saved.at(-1)).toEqual({ deliveryEstimate: { ar: 'غَدًا\u2028صباحًا' } })
})

/** Someone signs in on another tab of the same browser. */
async function signInElsewhere(context: BrowserContext, changes: object) {
  const other = await context.newPage()
  await other.route('**/api/**', route => route.abort())
  await other.goto('/contact')
  await other.evaluate(changes => {
    const user = JSON.parse(localStorage.getItem('user')!) as object
    localStorage.setItem('user', JSON.stringify({ ...user, ...changes }))
    localStorage.setItem('token', JSON.stringify('signed-in-again'))
  }, changes)
}
/** The owner removes the Store settings permission, and the same person signs in again in another tab. */
const losePermission = (context: BrowserContext) => signInElsewhere(context, { permissions: ['manage_pages_and_content'] })
const unfinishedSettings = { ...shopSettings, shipping: { ar: '', en: '' }, returns: { ar: '', en: '' }, deliveryEstimate: { ar: 'غداً', en: 'Within [number] days' } }

test('staff who lose the settings permission stop seeing unfinished settings in an open policy, and keep their text', async ({ page, context, baseURL }) => {
  await signIn(page, ['manage_pages_and_content', 'edit_store_settings'])
  const { sent } = await policiesApi(page, baseURL, [policy('shipping', { ar: '<p>أ</p>', en: '<p>ETA {deliveryEstimate}</p>' })])
  const settings = (url: URL) => url.pathname === '/api/settings'
  await page.route(settings, route => route.fulfill({ json: { ok: true, data: unfinishedSettings } }))
  await page.goto('/admin/policies/shipping')
  const sheet = page.getByRole('textbox', { name: 'Shipping, English' })
  await expect(sheet).toContainText('Within [number] days')
  await sheet.focus()
  await page.keyboard.press('ControlOrMeta+Home')
  await page.keyboard.type('Not saved yet. ')
  await page.route(settings, route => route.abort())
  await losePermission(context)
  await expect(sheet).not.toContainText('[number]')
  await expect(sheet).toContainText('Not saved yet. ETA')
  await page.getByRole('button', { name: 'Preview' }).click()
  await expect(page.locator('.pe-preview')).toContainText('Not saved yet. ETA')
  await expect(page.locator('.pe-preview')).not.toContainText('[number]')
  await page.getByRole('button', { name: 'Back to editor' }).click()
  await page.getByRole('button', { name: 'Save draft' }).click()
  await expect(page.getByText('Draft saved.')).toBeVisible()
  expect(sent[0].content?.en).toBe('<p>Not saved yet. ETA {deliveryEstimate}</p>')
})

const isSettings = (url: URL) => url.pathname === '/api/settings'
const terms = { ar: '<p>أ</p>', en: '<p>ETA {deliveryEstimate}. Returns {returnDays} days.</p>' }
/** Serves older settings to the first sign-in. After that, every request waits until the test answers it with the newer ones or fails it. */
async function changingSettings(page: Page) {
  const older = { ...shopSettings, deliveryEstimate: { ar: 'غداً', en: 'Tomorrow' } }
  const newer = { ...shopSettings, returnDays: 3, deliveryEstimate: { ar: 'الأسبوع القادم', en: 'Next week' } }
  let next: Promise<boolean> | undefined
  await page.route(isSettings, async route => {
    if (next && !await next) return route.abort()
    return route.fulfill({ json: { ok: true, data: next ? newer : older } })
  })
  return () => {
    let answer!: (ok: boolean) => void
    next = new Promise(resolve => { answer = resolve })
    return answer
  }
}

for (const [who, changes] of [['another person signs in', { id: 8 }], ['the same person signs in with fewer permissions', { permissions: ['manage_pages_and_content'] }]] as const) {
  test(`a policy waits for the current store settings after ${who}`, async ({ page, context, baseURL }) => {
    test.slow()
    await signIn(page, ['manage_pages_and_content', 'edit_store_settings'])
    await policiesApi(page, baseURL, [policy('shipping', terms), policy('returns', terms)])
    const hold = await changingSettings(page), sheet = page.locator('.pe-sheet[lang=en]'), retry = page.getByRole('button', { name: 'Retry' })
    const open = async (name: string) => {
      await page.getByRole('link', { name }).click()
      await page.getByRole('link', { name: 'Edit text' }).click()
    }
    const loaded = page.waitForResponse(response => isSettings(new URL(response.url())), { timeout: 30000 })
    await page.goto('/admin/pages')
    await (await loaded).finished()
    await expect(page.getByRole('link', { name: 'Shipping' })).toBeVisible()

    let answer = hold()
    const asked = page.waitForRequest(request => isSettings(new URL(request.url())))
    await signInElsewhere(context, changes)
    await asked
    await open('Shipping')
    await expect(page.getByRole('status', { name: 'Loading...' })).toBeVisible()
    await expect(sheet).toHaveCount(0)
    answer(false)
    await expect(retry).toBeVisible()
    await expect(sheet).toHaveCount(0)

    // A slow answer opens the editor when it arrives.
    answer = hold()
    const listed = page.waitForResponse(response => policyList(new URL(response.url())))
    await retry.click()
    await (await listed).finished()
    await page.evaluate(() => new Promise(resolve => { setTimeout(resolve, 200) }))
    await expect(sheet).toHaveCount(0)
    answer(true)
    await expect(sheet).toHaveText('ETA Next week. Returns 3 days.')
  })
}

test('an open policy warns when the store settings do not refresh, and publishes only with the current ones', async ({ page, baseURL }) => {
  test.slow()
  await signIn(page, ['manage_pages_and_content', 'edit_store_settings'])
  const { sent } = await policiesApi(page, baseURL, [policy('shipping', terms)])
  const hold = await changingSettings(page), sheet = page.locator('.pe-sheet[lang=en]'), dialog = page.getByRole('dialog')
  const warning = page.getByRole('alert').filter({ hasText: "The latest Store settings haven't loaded." })
  const publish = page.getByRole('button', { name: 'Publish', exact: true })
  const refresh = () => page.evaluate(() => { window.dispatchEvent(new Event('focus')) })
  await page.goto('/admin/policies/shipping')
  await expect(sheet).toHaveText('ETA Tomorrow. Returns 14 days.')

  // Staff save while the refresh has failed. The preview warns too.
  await sheet.focus()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(' More.')
  hold()(false)
  await refresh()
  await expect(warning).toBeVisible()
  await changePolicy(page, 'Save draft')
  await expect(page.getByRole('status').filter({ hasText: 'Draft saved.' })).toBeVisible()
  await expect(publish).toHaveAttribute('aria-disabled', 'true')
  // A phone shows the short word in a button that a finger can still press.
  await page.setViewportSize({ width: 390, height: 844 })
  const target = (await warning.getByRole('button', { name: 'Retry' }).boundingBox())!
  expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(44)
  // The fixed buttons do not repeat the warning. In a long text it can be off the screen, so Publish leads to Retry.
  const stopped = page.locator('.he-status').getByRole('status').filter({ hasText: "The latest Store settings haven't loaded." })
  await expect(stopped).toHaveCount(0)
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await publish.focus()
  await page.keyboard.press('Enter')
  await expect(warning.getByRole('button', { name: 'Retry' })).toBeFocused()
  await expect(warning).toBeInViewport({ ratio: 1 })
  await page.getByRole('button', { name: 'Preview' }).click()
  await expect(warning).toBeVisible()
  await expect(page.locator('.pe-preview')).toContainText('ETA Tomorrow')
  await page.getByRole('button', { name: 'Back to editor' }).click()
  let answer = hold()
  await warning.getByRole('button', { name: 'Retry' }).click()
  answer(true)
  await expect(sheet).toHaveText('ETA Next week. Returns 3 days. More.')
  await expect(warning).toHaveCount(0)

  // Staff confirm while a refresh runs, and the refresh is slow.
  answer = hold()
  const started = Date.now()
  await refresh()
  await publish.click()
  await dialog.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(stopped).toBeVisible()
  // Another focus starts a new request, but the warning still comes 4 seconds after the first.
  await page.waitForTimeout(Math.max(0, 3000 - (Date.now() - started)))
  await expect(warning).toHaveCount(0)
  await refresh()
  await expect(warning).toBeVisible({ timeout: 2500 })
  await expect(publish).toHaveAttribute('aria-disabled', 'true')
  await expect(stopped).toBeVisible()
  expect(sent.map(({ action }) => action)).toEqual(['draft'])
  answer(true)
  await expect(warning).toHaveCount(0)
  await expect(stopped).toHaveCount(0)
  await publish.click()
  await dialog.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(page.getByText('Page published in both languages.')).toBeVisible()
  expect(sent.map(({ action }) => action)).toEqual(['draft', 'publish'])
})

test('a policy does not publish when the store settings warning appears while the Publish dialog is open', async ({ page, baseURL }) => {
  await signIn(page, ['manage_pages_and_content', 'edit_store_settings'])
  const { sent } = await policiesApi(page, baseURL, [policy('shipping', { ...terms, en: `${terms.en}${'<p>Text</p>'.repeat(60)}` })])
  const hold = await changingSettings(page), sheet = page.locator('.pe-sheet[lang=en]'), dialog = page.getByRole('dialog')
  // The open dialog hides the rest of the page from roles.
  const warning = page.locator('.he-warning[role=alert]'), stopped = page.locator('.he-status [role=status]')
  const reason = "The latest Store settings haven't loaded. Shaded values may be out of date."
  await page.goto('/admin/policies/shipping')
  await sheet.focus()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(' More.')
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(dialog).toBeVisible()
  hold()(false)
  await page.evaluate(() => { window.dispatchEvent(new Event('focus')) })
  await expect(warning).toContainText(reason)
  await expect(stopped).toHaveText('')
  await dialog.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(dialog).toBeHidden()
  // The warning is far above, so the fixed buttons give the answer.
  await expect(warning).not.toBeInViewport()
  await expect(stopped).toHaveText(reason)
  await expect(stopped).toBeInViewport({ ratio: 1 })
  expect(sent).toEqual([])
})

for (const refreshed of [false, true]) test(`an earlier Store settings save does not replace a newer refresh that ${refreshed ? 'succeeded' : 'failed'}`, async ({ page, baseURL }) => {
  test.slow()
  await signIn(page, ['manage_pages_and_content', 'edit_store_settings'])
  const { sent } = await policiesApi(page, baseURL, [policy('shipping', terms)])
  const hold = await changingSettings(page), saving = Promise.withResolvers<void>(), sheet = page.locator('.pe-sheet[lang=en]')
  await page.route(url => url.pathname === '/api/admin/settings', async route => {
    await saving.promise
    await route.fulfill({ json: { ok: true, data: { ...shopSettings, returnDays: 18 } } })
  })
  await page.goto('/admin/settings')
  await page.getByRole('spinbutton', { name: 'Return window for sealed products (days)' }).fill('18')
  await page.getByRole('button', { name: 'Save section' }).click()
  await page.getByRole('link', { name: 'Pages', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click()
  await page.getByRole('link', { name: 'Shipping' }).click()
  await page.getByRole('link', { name: 'Edit text' }).click()
  await expect(sheet).toContainText('Returns 14 days.')

  hold()(refreshed)
  await page.evaluate(() => { window.dispatchEvent(new Event('focus')) })
  const warning = page.getByRole('alert').filter({ hasText: "The latest Store settings haven't loaded." })
  const publish = page.getByRole('button', { name: 'Publish', exact: true })
  if (refreshed) await expect(sheet).toContainText('Returns 3 days.')
  else await expect(warning).toBeVisible()
  const answer = hold(), asked = page.waitForRequest(request => isSettings(new URL(request.url())))
  saving.resolve()
  await asked
  if (refreshed) {
    await changePolicy(page, 'Publish')
    await expect(page.locator('.he-status').getByText("The latest Store settings haven't loaded.")).toBeVisible()
  } else {
    await expect(warning).toBeVisible()
    await expect(publish).toHaveAttribute('aria-disabled', 'true')
  }
  expect(sent).toEqual([])
  answer(true)
  await expect(sheet).toContainText('Returns 3 days.')
  await expect(warning).toHaveCount(0)
  await changePolicy(page, 'Publish')
  await expect(page.getByText('Page published in both languages.')).toBeVisible()
})

test('staff cannot save an unfinished announcement or popular search, and an older one does not block other changes', async ({ page, baseURL }) => {
  await signIn(page, ['edit_store_settings'])
  await pagesApi(page, baseURL, [])
  const saved: object[] = [], both = (text: string) => ({ ar: text, en: text })
  const data = { ...shopSettings, shipping: both(''), returns: both(''), popularSearches: [{ ar: 'عود', en: 'Oud' }],
    announcement: { enabled: false, ar: 'توصيل [ناقص]', en: 'Delivery [unfinished]', link: '' } }
  await page.route(url => url.pathname === '/api/settings', route => route.fulfill({ json: { ok: true, data } }))
  await page.route(url => url.pathname === '/api/admin/settings', route => {
    const changes = route.request().postDataJSON() as { announcement?: object }
    saved.push(changes)
    Object.assign(data.announcement, changes.announcement)
    return route.fulfill({ json: { ok: true, data } })
  })
  await page.goto('/admin/settings')
  const save = page.getByRole('button', { name: 'Save section' }), blank = '\u2028\u2800'
  const refused = async (field: Locator, reason: 'valueMissing' | 'patternMismatch') => {
    await save.click()
    await expect(field).toBeFocused()
    expect(await field.evaluate((input: HTMLInputElement, reason) => input.validity[reason], reason)).toBe(true)
  }
  const brackets = async (field: Locator) => {
    await save.click()
    await expect(field).toBeFocused()
    expect(await field.evaluate((input: HTMLInputElement) => input.validationMessage)).toContain('[square brackets]')
  }

  await page.getByRole('button', { name: 'Announcement bar' }).click()
  await page.getByRole('textbox', { name: 'Link (optional)' }).fill('/sale')
  await save.click()
  await expect(page.getByText('Settings saved')).toBeVisible()
  // Turning the bar on shows the older texts.
  const arabic = page.getByRole('textbox', { name: 'Arabic', exact: true }), english = page.getByRole('textbox', { name: 'English', exact: true })
  await page.getByRole('checkbox', { name: 'Show announcement' }).check()
  await brackets(arabic)
  await arabic.fill(blank)
  await refused(arabic, 'patternMismatch')
  // Pasted text can contain line separators.
  await arabic.fill('توصيل\u2028اليوم')
  await brackets(english)
  await english.fill('Delivery today')
  await save.click()
  await expect(page.getByText('Settings saved')).toBeVisible()
  // Only a bar that is on needs both languages.
  await english.fill('')
  await refused(english, 'valueMissing')
  await page.getByRole('checkbox', { name: 'Show announcement' }).uncheck()
  await save.click()
  await expect(page.getByText('Settings saved')).toBeVisible()

  await page.getByRole('button', { name: 'Popular searches' }).click()
  await page.getByRole('button', { name: 'Add term' }).click()
  await page.getByRole('textbox', { name: 'Arabic 2' }).fill('ورد')
  const term = page.getByRole('textbox', { name: 'English 2' })
  await term.fill('Rose [unfinished]')
  await brackets(term)
  await term.fill(blank)
  await refused(term, 'patternMismatch')
  await term.fill('Rose\u2029oil')
  await save.click()
  await expect(page.getByText('Settings saved')).toBeVisible()
  expect(saved).toEqual([{ announcement: { link: '/sale' } }, { announcement: { enabled: true, ar: 'توصيل\u2028اليوم', en: 'Delivery today' } },
    { announcement: { enabled: false, en: '' } }, { popularSearches: { from: [{ ar: 'عود', en: 'Oud' }], to: [{ ar: 'عود', en: 'Oud' }, { ar: 'ورد', en: 'Rose\u2029oil' }] } }])
})

for (const [way, unsaved] of [['reload it', 'Mine'], ['go back to another policy', undefined]] as const) {
  test(`an open policy keeps its text after staff lose the settings permission, but waits for the current settings when they ${way}`, async ({ page, context, baseURL }) => {
    test.slow()
    await signIn(page, ['manage_pages_and_content', 'edit_store_settings'])
    const { answers } = await policiesApi(page, baseURL, [policy('shipping', terms), policy('returns', terms)])
    const hold = await changingSettings(page), sheet = page.locator('.pe-sheet[lang=en]'), retry = page.getByRole('button', { name: 'Retry' })
    await page.goto('/admin/policies/shipping')
    await expect(sheet).toHaveText('ETA Tomorrow. Returns 14 days.')
    if (!unsaved) {
      await page.getByRole('link', { name: 'All pages' }).click()
      await page.getByRole('link', { name: 'Returns' }).click()
      await page.getByRole('link', { name: 'Edit text' }).click()
      await expect(page.getByRole('textbox', { name: 'Returns, English' })).toHaveText('ETA Tomorrow. Returns 14 days.')
    }
    hold()(false)
    const failed = page.waitForEvent('requestfailed', request => isSettings(new URL(request.url())))
    await losePermission(context)
    await failed
    await expect(sheet).toHaveText('ETA Tomorrow. Returns 14 days.')

    if (unsaved) {
      await sheet.fill(unsaved)
      answers.push({ status: 409 })
      await page.getByRole('button', { name: 'Save draft' }).click()
      await expect(page.getByText('Another editor saved changes.')).toBeVisible()
      await expect(sheet).toHaveText(unsaved)
      await page.getByRole('button', { name: 'Reload' }).click()
      await page.getByRole('dialog').getByRole('button', { name: 'Reload' }).click()
    } else {
      // The browser's history list can jump from one policy to another, so the screen itself never closes.
      await page.evaluate(() => { history.go(-3) })
      await expect(page).toHaveURL(/policies\/shipping$/)
    }
    await expect(retry).toBeVisible()
    await expect(sheet).toHaveCount(0)
    if (!unsaved) {
      // The policy that was open when the permission was lost has closed too.
      await page.evaluate(() => { history.go(3) })
      await expect(page).toHaveURL(/policies\/returns$/)
      await expect(retry).toBeVisible()
      await expect(sheet).toHaveCount(0)
    }
    const answer = hold()
    await retry.click()
    answer(true)
    await expect(sheet).toHaveText('ETA Next week. Returns 3 days.')
  })
}

test('a late settings save never brings unfinished settings back after staff lose the permission', async ({ page, context, baseURL }) => {
  test.slow()
  await signIn(page, ['manage_pages_and_content', 'edit_store_settings'])
  await policiesApi(page, baseURL, [policy('shipping', { ar: '<p>أ</p>', en: '<p>ETA {deliveryEstimate}</p>' })])
  let answer: object = unfinishedSettings, release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route(url => url.pathname === '/api/settings', route => route.fulfill({ json: { ok: true, data: answer } }))
  await page.route(url => url.pathname === '/api/admin/settings', async route => { await held; await route.fulfill({ json: { ok: true, data: unfinishedSettings } }) })
  await page.goto('/admin/settings')
  await page.getByRole('spinbutton', { name: 'Return window' }).fill('30')
  const saving = page.waitForRequest(request => new URL(request.url()).pathname === '/api/admin/settings')
  await page.getByRole('button', { name: 'Save section' }).click()
  await saving
  answer = { ...unfinishedSettings, deliveryEstimate: { ar: 'غداً', en: '' } }
  await losePermission(context)
  await expect(page.getByRole('alert')).toContainText('Ask the owner for permission.')
  const refreshed = page.waitForResponse(response => new URL(response.url()).pathname === '/api/settings')
  await page.evaluate(() => { window.dispatchEvent(new Event('focus')) })
  await refreshed
  await page.getByRole('link', { name: 'Pages', exact: true }).click()
  await page.getByRole('link', { name: 'Shipping' }).click()
  await page.getByRole('link', { name: 'Edit text' }).click()
  const sheet = page.getByRole('textbox', { name: 'Shipping, English' })
  await expect(sheet).toHaveText('ETA')
  await sheet.focus()
  await page.keyboard.press('ControlOrMeta+Home')
  await page.keyboard.type('Not saved yet. ')
  const answered = page.waitForResponse(response => new URL(response.url()).pathname === '/api/admin/settings')
  release()
  await (await answered).finished()
  await page.evaluate(() => new Promise(resolve => { setTimeout(resolve, 100) }))
  await expect(sheet).toHaveText('Not saved yet. ETA')
})

test('store settings loaded for one staff account never appear for the next one', async ({ page, context, baseURL }) => {
  await signIn(page, ['edit_store_settings'])
  await pagesApi(page, baseURL, [])
  const data = { ...shopSettings, shipping: { ar: '', en: '' }, returns: { ar: '', en: '' }, deliveryEstimate: { ar: 'غداً', en: 'Within [number] days' } }
  await page.route(url => url.pathname === '/api/settings', route => route.fulfill({ json: { ok: true, data } }))
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route(url => url.pathname === '/api/admin/settings', async route => { await held; await route.fulfill({ json: { ok: true, data } }) })
  await page.goto('/admin/settings')
  const estimate = page.getByRole('textbox', { name: 'English', exact: true }), retry = page.getByRole('button', { name: 'Retry' })
  await expect(estimate).toHaveValue('Within [number] days')
  await page.getByRole('spinbutton', { name: 'Return window' }).fill('30')
  const saving = page.waitForRequest(request => new URL(request.url()).pathname === '/api/admin/settings')
  await page.getByRole('button', { name: 'Save section' }).click()
  await saving
  await page.route(url => url.pathname === '/api/settings', route => route.abort())
  const other = await context.newPage()
  await other.route('**/api/**', route => route.abort())
  await other.goto('/contact')
  await other.evaluate(() => {
    const user = JSON.parse(localStorage.getItem('user')!) as { id: number }
    localStorage.setItem('user', JSON.stringify({ ...user, id: user.id + 1 }))
    localStorage.setItem('token', JSON.stringify('another-account'))
  })
  await expect(retry).toBeVisible()
  const answered = page.waitForResponse(response => new URL(response.url()).pathname === '/api/admin/settings')
  release()
  await (await answered).finished()
  await page.evaluate(() => new Promise(resolve => { setTimeout(resolve, 100) }))
  await expect(estimate).toHaveCount(0)
  await expect(retry).toBeVisible()
})

test('shoppers read published policies, and older links still reach the privacy text', async ({ page, baseURL }) => {
  test.slow()
  const published: Partial<Record<PolicySlug, string>> = { returns: '<h2>Refunds</h2><p>See <a href="/terms">our terms</a>.</p>' }
  await signIn(page, [])
  await pagesApi(page, baseURL, [])
  await page.route(url => url.pathname.startsWith('/api/policies/'), route => {
    const slug = route.request().url().split('/').at(-1) as PolicySlug, html = published[slug]
    const data: PolicyPage = { slug, live: Object.keys(published) as PolicySlug[], publishedAt: null, html: html ? { ar: html, en: html } : null }
    return route.fulfill({ json: { ok: true, data } })
  })
  await page.route('**/returns', async route => {
    if (route.request().resourceType() !== 'document') return route.fallback()
    const response = await route.fetch()
    await route.fulfill({ response, body: (await response.text()).replace('<title>', '<title data-served lang="en">').replace('<meta name="description"', '<meta data-served name="description"') })
  })
  await page.goto('/returns')
  const policies = page.getByRole('navigation', { name: 'Store policies' })
  await expect(policies.getByRole('link')).toHaveText(['Returns', 'Privacy policy', 'Terms and conditions'])
  await expect(page).toHaveTitle('Returns — AlBahar Perfumes')
  await expect(page.locator('meta[name=description]')).toHaveAttribute('content', 'See our terms.')
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', /\/returns$/)
  await expect(page.locator('link[rel=alternate][hreflang]')).toHaveCount(3)
  await page.getByRole('link', { name: 'Refunds' }).press('Enter')
  await expect(page.getByRole('heading', { name: 'Refunds' })).toBeFocused()
  await page.evaluate(() => { document.body.dataset.kept = 'yes' })
  await page.getByRole('link', { name: 'our terms' }).click()
  await expect(page.getByRole('heading', { name: 'Terms & Conditions' })).toBeVisible()
  await expect(page.locator('body')).toHaveAttribute('data-kept', 'yes')
  // Other spellings open the page at its one address.
  await page.evaluate(() => { history.pushState(null, '', '/ReTurns/'); dispatchEvent(new PopStateEvent('popstate')) })
  await expect(page).toHaveURL(/\/returns$/)
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', /\/returns$/)
  await page.getByRole('link', { name: 'our terms' }).click()
  await expect(page.getByRole('heading', { name: 'Terms & Conditions' })).toBeVisible()
  // Never show an older text as the current policy.
  await page.route('**/api/policies/returns', route => route.fulfill({ status: 404, json: { ok: false } }))
  await page.goBack()
  await expect(page.getByRole('alert')).toContainText('Failed to load data')
  await expect(page.locator('meta[name=description]')).toHaveCount(1)
  await expect(page.getByText('our terms')).toHaveCount(0)
  await page.unroute('**/api/policies/returns')
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByRole('link', { name: 'our terms' })).toBeVisible()
  await page.goto('/shipping')
  await expect(page.getByRole('heading', { name: 'Page Not Found' })).toBeVisible()

  await page.goto('/terms#privacy')
  await expect(page.locator('#privacy')).toBeInViewport()
  published.terms = '<p>New terms</p>'
  await page.reload()
  await expect(page).toHaveURL(/\/privacy$/)
  await expect(page.getByText('Microsoft Clarity records')).toBeVisible()
  published.privacy = '<p>New privacy text</p>'
  await page.goto('/terms#privacy')
  await expect(page.getByText('New privacy text')).toBeVisible()
  await expect(page.getByText('Microsoft Clarity records')).toHaveCount(0)
})
