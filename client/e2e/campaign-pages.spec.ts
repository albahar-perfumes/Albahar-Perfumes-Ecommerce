import { expect, test, type Page } from '@playwright/test'
import { originalSections, type HomeSection, type PageEditor, type PageSearch } from '../../server/lib/homepage'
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
  const failures = new Map<string, number>()
  await page.route('**/*', route => {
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
      if (body) pages.splice(1, 0, { ...home, kind: 'campaign', slug: body.slug, search: body.search, live: false, revision: 0, image: null, publishedBy: null, published: null })
      return respond(body ? pages[1] : pages, body ? 201 : 200)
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
    return respond(next)
  })
  return { failNext: (action: string, status: number) => failures.set(action, status) }
}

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
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(page.getByText('Page published in both languages.')).toBeVisible()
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
  await expect(page.getByText('Search title and description saved.')).toBeVisible()
  expect(pages[0].search).toEqual({ title: { ar: 'العود في الكويت', en: 'Oud in Kuwait' }, description: { ar: '', en: '' } })
  await page.getByRole('link', { name: 'Edit sections' }).click()
  await expect(page.getByRole('heading', { name: 'Homepage editor' })).toBeVisible()
})

test('on a phone, staff move between the list and one page without losing their place', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const campaign: PageEditor = { ...home, kind: 'campaign', slug: 'oud-fest', search: { title: { ar: 'مهرجان العود', en: 'Oud fest' }, description: { ar: '', en: '' } } }
  await signIn(page, ['manage_pages_and_content'])
  await pagesApi(page, baseURL, [home, campaign])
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
  page.on('request', request => { if (request.url().includes('/api/admin/pages')) requests.push(request.url()) })
  await page.goto('/admin/reviews')
  await expect(page.getByRole('link', { name: 'Reviews' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Pages', exact: true })).toHaveCount(0)
  for (const path of ['/admin/pages', '/admin/pages/oud-fest']) {
    await page.goto(path)
    await expect(page.getByRole('alert')).toContainText('Ask the owner for permission.')
  }
  expect(requests).toEqual([])
})
