import { writeFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test'
import { originalSections, type HomeLibrary, type HomeSection } from '../../server/lib/homepage'
import type { AdminBook } from '../src/lib/api/library'

const oud: AdminBook = { id: 1, file_version: 'oud-pdf', slug: 'oud', title_ar: 'العود من الشجرة إلى المجمر', title_en: 'Oud from tree to incense burner',
  description_ar: 'كيف يتكوّن العود في الشجرة؟', description_en: 'Learn how oud forms in a tree.', language: 'ar', cover: 'book-oud.webp', size: 8808038, published: true }
const gift: AdminBook = { ...oud, id: 2, slug: 'perfume-as-a-gift', title_ar: 'العطر هدية', title_en: 'Perfume as a gift', description_en: 'Gift ideas for Eid.', cover: null, size: 5138022 }
const musk: AdminBook = { ...oud, id: 3, slug: 'musk', title_ar: 'دليل المسك', title_en: 'A short guide to musk', description_en: 'Compare white and black musk.', language: 'en', cover: 'book-musk.webp', size: 2831155 }
// A wide photo and a tall one, so the test can tell that each fills the same shape.
const photo = (width: number, height: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#7a3"/></svg>`

async function shop(page: Page, baseURL: string | undefined, books: AdminBook[] | (() => AdminBook[])) {
  await page.addInitScript(() => {
    localStorage.setItem('locale', 'en')
    localStorage.setItem('cookie-consent:v1', 'rejected')
  })
  await page.context().route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== baseURL) return route.abort()
    if (url.pathname === '/api/library') return route.fulfill({ json: { ok: true, data: typeof books === 'function' ? books() : books } })
    if (url.pathname.startsWith('/imgs/book-')) {
      return route.fulfill({ contentType: 'image/svg+xml', body: url.pathname.includes('oud') ? photo(1600, 600) : photo(500, 1500) })
    }
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { ok: true, data: [], total: 0 } })
    return route.continue()
  })
}

test('shoppers open a book from the cover grid and read or download its PDF', async ({ page, baseURL }) => {
  let live = [oud, gift, musk]
  await shop(page, baseURL, () => live)
  await page.goto('/library')
  await expect(page.getByRole('heading', { level: 1, name: 'Perfume library' })).toBeVisible()
  const covers = page.locator('.library-books .book-cover')
  await expect(covers).toHaveCount(3)
  const sizes = await covers.evaluateAll(list => list.map(cover => [Math.round(cover.clientWidth), Math.round(cover.clientHeight)]))
  expect(new Set(sizes.map(String)).size).toBe(1)
  expect(sizes[0][1] / sizes[0][0]).toBeCloseTo(4 / 3, 1)
  await expect(page.locator('.book-cover-plain')).toHaveText('Perfume as a gift')
  await expect(page.getByRole('link', { name: /Read|Download/ })).toHaveCount(0)

  await page.getByRole('link', { name: 'Perfume as a gift' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Perfume as a gift' })).toBeVisible()
  await expect(page).toHaveTitle('Perfume as a gift — AlBahar Perfumes')
  await expect(page.locator('.library-facts')).toContainText('Arabic')
  await expect(page.locator('.library-facts')).toContainText('PDF, 4.9 MB')
  const read = page.getByRole('link', { name: 'Read the book (opens in a new tab)' })
  await expect(read).toHaveAttribute('href', '/documents/library/perfume-as-a-gift?lang=en')
  await expect(read).toHaveAttribute('target', '_blank')
  await expect(page.getByRole('link', { name: 'Download' })).toHaveAttribute('href', '/documents/library/perfume-as-a-gift?lang=en&download')
  await expect(page.getByRole('heading', { name: 'More books' })).toBeVisible()
  await expect(page.locator('.library-more h3')).toHaveText([oud.title_en, musk.title_en])
  await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(1)
  const data = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent() ?? '')
  expect([data['@type'], data.name, data.inLanguage]).toEqual(['Book', 'Perfume as a gift', 'ar'])

  // Staff unpublish a book while the shopper reads another one.
  live = live.filter(book => book !== musk)
  await page.getByRole('link', { name: musk.title_en }).click()
  await expect(page.getByRole('heading', { name: 'Page Not Found' })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { level: 1, name: 'Perfume as a gift' })).toBeVisible()

  await page.getByRole('link', { name: 'All books' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Perfume library' })).toBeVisible()
  await page.goto('/library/missing')
  await expect(page.getByRole('heading', { name: 'Page Not Found' })).toBeVisible()
})

test('going back to a book that staff unpublished never shows it again, even before the list loads', async ({ page, baseURL }) => {
  let live = [oud, gift], held = 0, release = () => {}
  let gate: Promise<void> | null = null
  await shop(page, baseURL, () => live)
  await page.context().route('**/api/library', async route => {
    if (gate) held++
    await gate
    return route.fallback()
  })
  await page.goto('/library/oud')
  await expect(page.getByRole('heading', { level: 1, name: oud.title_en })).toBeVisible()
  gate = new Promise<void>(resolve => { release = resolve })
  await page.getByRole('link', { name: gift.title_en }).click()
  await expect.poll(() => held).toBeGreaterThan(0)
  live = [gift]
  const before = held
  await page.goBack()
  await expect.poll(() => held).toBeGreaterThan(before)
  await expect(page).toHaveURL(/\/library\/oud$/)
  await expect(page.getByRole('heading', { level: 1, name: oud.title_en })).toHaveCount(0)
  await expect(page.getByRole('link', { name: /Read the book/ })).toHaveCount(0)
  await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(0)
  release()
  await expect(page.getByRole('heading', { name: 'Page Not Found' })).toBeVisible()
})

test('on a phone the book page shows Read and Download on the first screen, before the cover', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await shop(page, baseURL, [oud, gift, musk])
  await page.goto('/library/oud')
  const read = page.getByRole('link', { name: 'Read the book (opens in a new tab)' })
  await expect(read).toBeInViewport()
  const top = async (selector: string) => (await page.locator(selector).first().boundingBox())!.y
  const cover = await top('.library-book > .book-cover')
  expect(await top('.library-book h1')).toBeLessThan(cover)
  expect(await top('.library-actions')).toBeLessThan(cover)
  const more = await page.locator('.library-more .book-cover').evaluateAll(list => list.map(cover => cover.getBoundingClientRect().top))
  expect(more).toHaveLength(2)
  expect(Math.abs(more[0] - more[1])).toBeLessThan(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('the library is in Arabic, and an empty library says so', async ({ page, baseURL }) => {
  await shop(page, baseURL, [])
  await page.addInitScript(() => localStorage.setItem('locale', 'ar'))
  await page.goto('/library')
  await expect(page.getByRole('heading', { level: 1, name: 'مكتبة العطور' })).toBeVisible()
  await expect(page.getByRole('main').getByRole('status')).toHaveText('لا توجد كتب بعد')
})

test('staff add a book without a cover, publish it, reorder the list and delete it', async ({ page, baseURL }) => {
  await page.addInitScript(() => {
    localStorage.setItem('locale', JSON.stringify('en'))
    localStorage.setItem('user', JSON.stringify({ id: 1, role: 'staff', name_en: 'Sam', permissions: ['manage_documents_and_library'] }))
  })
  let books: AdminBook[] = [oud]
  const sent: { method: string; body: unknown }[] = []
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin !== baseURL) return route.abort()
    if (url.pathname.startsWith('/imgs/')) return route.fulfill({ contentType: 'image/svg+xml', body: photo(900, 1200) })
    if (!url.pathname.startsWith('/api/admin/library')) return url.pathname.startsWith('/api/') ? route.fulfill({ json: { ok: true, data: [] } }) : route.continue()
    const request = route.request(), method = request.method()
    if (method === 'POST') {
      const body = request.postData() ?? ''
      sent.push({ method, body: body.includes('name="cover"') })
      books = [...books, { ...gift, published: false }]
    }
    if (method === 'PATCH') books = books.map(b => b.id === Number(url.pathname.split('/').pop()) ? { ...b, ...request.postDataJSON() } : b)
    if (method === 'PUT') {
      const { to } = request.postDataJSON() as { to: number[] }
      sent.push({ method, body: to })
      books = to.map(id => books.find(b => b.id === id)!)
    }
    if (method === 'DELETE') books = books.filter(b => b.id !== gift.id)
    return route.fulfill({ json: { ok: true, data: { books, id: gift.id } } })
  })
  await page.goto('/admin/library')
  await expect(page.getByRole('heading', { level: 1, name: 'Library books' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Admin pages' }).getByRole('link', { name: 'Library books' })).toHaveAttribute('aria-current', 'page')

  await page.getByRole('button', { name: 'Add a book' }).click()
  await page.getByRole('radio', { name: 'Arabic' }).check()
  await page.getByLabel('English title').fill('Perfume as a gift')
  await page.getByLabel('Arabic title').fill('العطر هدية')
  await page.getByLabel('English description').fill('Gift ideas for Eid.')
  await page.getByLabel('Arabic description').fill('أفكار لهدايا العيد.')
  await expect(page.locator('.book-cover-plain')).toHaveText('Perfume as a gift')
  await page.getByLabel('Choose a PDF').setInputFiles({ name: 'gift.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nstartxref\n9\n%%EOF') })
  await page.getByRole('button', { name: 'Upload book' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Perfume as a gift' })).toBeFocused()
  expect(sent[0]).toEqual({ method: 'POST', body: false })
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Unpublish' })).toBeVisible()

  await page.getByRole('button', { name: 'Move Perfume as a gift up' }).click()
  await expect(page.getByRole('button', { name: 'Move Perfume as a gift down' })).toBeFocused()
  expect(sent[1]).toEqual({ method: 'PUT', body: [gift.id, oud.id] })

  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'All books' }).click()
  await page.getByRole('button', { name: /^Perfume as a gift/ }).click()
  await page.getByRole('button', { name: 'Delete book' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Library books' })).toBeFocused()
  await expect(page.getByRole('button', { name: /^Perfume as a gift/ })).toHaveCount(0)
})

const image = { name: 'cover.png', mimeType: 'image/png', buffer: Buffer.from('png') }
const file = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nstartxref\n9\n%%EOF') })
const coverLost = 'The cover image is no longer available. Select "Replace cover" to choose the image again or "Remove cover" to continue without a cover.'

/** The staff editor on a phone. Cover uploads wait until the test finishes them, and `answer` can hold or refuse a save. */
async function editor(page: Page, baseURL: string | undefined) {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    localStorage.setItem('locale', JSON.stringify('en'))
    localStorage.setItem('user', JSON.stringify({ id: 1, role: 'staff', name_en: 'Sam', permissions: ['manage_documents_and_library'] }))
  })
  let books: AdminBook[] = [{ ...oud, cover: null }, musk]
  const state = { uploads: [] as (() => void)[], sent: [] as unknown[], answer: async () => 200, listDown: false }
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin !== baseURL) return route.abort()
    if (url.pathname.startsWith('/imgs/')) return route.fulfill({ contentType: 'image/svg+xml', body: photo(900, 1200) })
    if (!url.pathname.startsWith('/api/admin/library')) return url.pathname.startsWith('/api/') ? route.fulfill({ json: { ok: true, data: [] } }) : route.continue()
    const request = route.request(), method = request.method()
    if (url.pathname === '/api/admin/library/cover') {
      const name = `book-${state.uploads.length}.webp`
      await new Promise<void>(resolve => { state.uploads.push(resolve) })
      return route.fulfill({ json: { ok: true, data: name } })
    }
    if (method !== 'GET') {
      const form = request.postData() ?? ''
      state.sent.push(method === 'PATCH' ? request.postDataJSON()
        : { cover: /name="cover"\r\n\r\n(.*)\r\n/.exec(form)?.[1], pdf: /filename="(.*)"/.exec(form)?.[1] })
      const status = await state.answer()
      if (status !== 200) return route.fulfill({ status, json: { ok: false, error: 'Cover not found' } })
      books = method === 'PATCH' ? books.map(b => b.id === Number(url.pathname.split('/').pop()) ? { ...b, ...request.postDataJSON() } : b)
        : method === 'POST' ? [...books, { ...gift, published: false }] : books
    } else if (state.listDown) return route.fulfill({ status: 503, json: { ok: false, error: 'Unavailable' } })
    return route.fulfill({ json: { ok: true, data: { books, id: gift.id } } })
  })
  await page.goto('/admin/library')
  await expect(page.getByRole('heading', { level: 1, name: 'Library books' })).toBeVisible()
  return state
}
async function fillNewBook(page: Page) {
  await page.getByRole('button', { name: 'Add a book' }).click()
  await page.getByRole('radio', { name: 'Arabic' }).check()
  await page.getByLabel('English title').fill('Perfume as a gift')
  await page.getByLabel('Arabic title').fill('العطر هدية')
  await page.getByLabel('English description').fill('Gift ideas for Eid.')
  await page.getByLabel('Arabic description').fill('أفكار لهدايا العيد.')
  await page.getByLabel('Choose a PDF').setInputFiles(file('gift.pdf'))
}
/** Saves the musk guide with a new cover that the server has already deleted, and opens another book before the answer. */
async function saveLostCover(page: Page, state: Awaited<ReturnType<typeof editor>>) {
  let refuse = () => {}
  state.answer = () => new Promise<number>(resolve => { refuse = () => resolve(422) })
  await page.getByRole('button', { name: /^A short guide/ }).click()
  await page.getByLabel('Replace cover').setInputFiles(image)
  await expect.poll(() => state.uploads.length).toBe(1)
  state.uploads[0]()
  await expect(page.getByText('Unsaved changes')).toBeVisible()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect.poll(() => state.sent.length).toBe(1)
  await page.getByRole('button', { name: 'All books' }).click()
  await page.getByRole('button', { name: /^Oud from tree/ }).click()
  refuse()
}
/** Drops a file on a picker. Only Chromium lets a test drop a real file. The others get the change event that a drop causes. */
async function drop(page: Page, picker: Locator, dropped: ReturnType<typeof file>, info: TestInfo) {
  if (info.project.name !== 'chromium') return picker.setInputFiles(dropped)
  const path = info.outputPath(dropped.name)
  await writeFile(path, dropped.buffer)
  await picker.scrollIntoViewIfNeeded()
  const box = (await picker.boundingBox())!
  const browser = await page.context().newCDPSession(page)
  for (const type of ['dragEnter', 'dragOver', 'drop'] as const) {
    await browser.send('Input.dispatchDragEvent', {
      type, x: box.x + box.width / 2, y: box.y + box.height / 2, data: { items: [], files: [path], dragOperationsMask: 1 },
    })
  }
}

test('staff keep their edits while a cover uploads, and nothing else changes the book while Save waits for it', async ({ page, baseURL }) => {
  const state = await editor(page, baseURL)
  await page.getByRole('button', { name: /^Oud from tree/ }).click()
  await page.getByLabel('Choose a cover').setInputFiles(image)
  await expect.poll(() => state.uploads.length).toBe(1)
  await page.getByLabel('English title').fill('Oud, from tree to burner')
  state.uploads[0]()
  await expect(page.getByRole('img', { name: 'Book cover preview' })).toBeVisible()
  await expect(page.getByLabel('English title')).toHaveValue('Oud, from tree to burner')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Book saved.')).toBeVisible()
  expect(state.sent).toEqual([{ title_en: 'Oud, from tree to burner', cover: 'book-0.webp' }])

  await page.getByLabel('Replace cover').setInputFiles(image)
  await expect.poll(() => state.uploads.length).toBe(2)
  await page.getByRole('button', { name: 'Save' }).click()
  const publish = page.getByRole('button', { name: 'Unpublish' })
  for (const control of [publish, page.getByRole('button', { name: 'Delete book' }), page.getByRole('radio', { name: 'English' })]) {
    await expect(control).toHaveAttribute('aria-disabled', 'true')
  }
  await publish.press('Enter')
  await expect(page.getByText('Book saved.')).toHaveCount(0)
  state.uploads[1]()
  await expect(page.getByText('Book saved.')).toBeVisible()
  expect(state.sent.slice(1)).toEqual([{ cover: 'book-1.webp' }])
  await expect(page.getByRole('button', { name: 'Delete book' })).not.toHaveAttribute('aria-disabled')
})

test('a new book keeps its words and its cover upload while staff look at the list', async ({ page, baseURL }) => {
  const state = await editor(page, baseURL)
  await fillNewBook(page)
  await page.getByLabel('Choose a cover').setInputFiles(image)
  await expect.poll(() => state.uploads.length).toBe(1)
  await page.getByRole('button', { name: 'All books' }).click()
  await page.getByRole('button', { name: 'Add a book' }).click()
  await expect(page.getByLabel('English title')).toHaveValue('Perfume as a gift')
  await page.getByRole('button', { name: 'Upload book' }).click()
  await expect(page.getByRole('button', { name: 'Upload book' })).toHaveAttribute('aria-disabled', 'true')
  expect(state.sent).toEqual([])
  state.uploads[0]()
  await expect(page.getByRole('heading', { level: 2, name: 'Perfume as a gift' })).toBeFocused()
  expect(state.sent).toEqual([{ cover: 'book-0.webp', pdf: 'gift.pdf' }])
})

test('an image dropped while a cover uploads does not replace it', async ({ page, baseURL }, info) => {
  const state = await editor(page, baseURL)
  await fillNewBook(page)
  const picker = page.getByLabel('Choose a cover')
  await picker.setInputFiles(image)
  await expect.poll(() => state.uploads.length).toBe(1)
  await drop(page, picker, { ...image, name: 'other.png' }, info)
  await page.getByRole('button', { name: 'Upload book' }).click()
  await expect(page.getByRole('button', { name: 'Upload book' })).toHaveAttribute('aria-disabled', 'true')
  expect(state.uploads).toHaveLength(1)
  state.uploads[0]()
  await expect(page.getByRole('heading', { level: 2, name: 'Perfume as a gift' })).toBeFocused()
  expect(state.sent).toEqual([{ cover: 'book-0.webp', pdf: 'gift.pdf' }])
})

test('a PDF dropped while a new book waits for its cover does not replace the chosen one', async ({ page, baseURL }, info) => {
  const state = await editor(page, baseURL)
  await fillNewBook(page)
  await page.getByLabel('Choose a cover').setInputFiles(image)
  await expect.poll(() => state.uploads.length).toBe(1)
  await page.getByRole('button', { name: 'Upload book' }).click()
  await expect(page.getByRole('button', { name: 'Upload book' })).toHaveAttribute('aria-disabled', 'true')
  await drop(page, page.getByLabel('Change PDF'), file('other.pdf'), info)
  await expect(page.getByText('gift.pdf')).toBeVisible()
  await expect(page.getByText('other.pdf')).toHaveCount(0)
  state.uploads[0]()
  await expect(page.getByRole('heading', { level: 2, name: 'Perfume as a gift' })).toBeFocused()
  expect(state.sent).toEqual([{ cover: 'book-0.webp', pdf: 'gift.pdf' }])
})

test('a missing cover is reported on its own book, also when staff have moved on', async ({ page, baseURL }) => {
  const state = await editor(page, baseURL)
  const saveFailed = page.getByText(/^Could not save/)
  await saveLostCover(page, state)
  await expect(page.getByText('Could not save "A short guide to musk". The cover image is no longer available.')).toBeVisible()
  await expect(page.getByText(coverLost)).toHaveCount(0)
  await page.getByRole('button', { name: 'All books' }).click()
  await page.getByRole('button', { name: /^A short guide/ }).click()
  await expect(page.getByText(coverLost)).toBeVisible()
  await expect(saveFailed).toBeVisible()
  await page.getByRole('button', { name: 'Remove cover' }).click()
  await expect(page.getByText(coverLost)).toHaveCount(0)
  await expect(saveFailed).toHaveCount(0)
  await page.getByRole('button', { name: 'All books' }).click()

  let refuse = () => {}
  state.answer = () => new Promise<number>(resolve => { refuse = () => resolve(422) })
  await fillNewBook(page)
  await page.getByLabel('Choose a cover').setInputFiles(image)
  await expect.poll(() => state.uploads.length).toBe(2)
  state.uploads[1]()
  await expect(page.getByRole('img', { name: 'Book cover preview' })).toBeVisible()
  await page.getByRole('button', { name: 'Upload book' }).click()
  await expect.poll(() => state.sent.length).toBe(2)
  await page.getByRole('button', { name: 'All books' }).click()
  refuse()
  await expect(page.getByText('Could not save "Perfume as a gift". The cover image is no longer available.')).toBeVisible()
  await page.getByRole('button', { name: 'Add a book' }).click()
  await expect(page.getByText(coverLost)).toBeVisible()
  await expect(page.getByText('gift.pdf')).toBeVisible()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(saveFailed).toHaveCount(0)
  await page.getByRole('button', { name: 'Add a book' }).click()
  await expect(page.getByText(coverLost)).toHaveCount(0)
})

test('a failed save is still named when the list cannot reload, and after it reloads', async ({ page, baseURL }) => {
  const state = await editor(page, baseURL)
  const saveFailed = page.getByText('Could not save "A short guide to musk". The cover image is no longer available.')
  await expect(page.getByRole('button', { name: /^A short guide/ })).toBeVisible()
  state.listDown = true
  await saveLostCover(page, state)
  await expect(page.getByText('This list may be out of date.')).toBeVisible({ timeout: 15000 })
  await expect(saveFailed).toBeVisible()
  state.listDown = false
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByText('The list is up to date.')).toBeVisible()
  await expect(saveFailed).toBeVisible()
})

test('a missing cover stays reported when its replacement is rejected', async ({ page, baseURL }) => {
  const state = await editor(page, baseURL)
  const saveFailed = page.getByText(/^Could not save/)
  await saveLostCover(page, state)
  await expect(saveFailed).toBeVisible()
  await page.getByRole('button', { name: 'All books' }).click()
  await page.getByRole('button', { name: /^A short guide/ }).click()
  await page.getByLabel('Replace cover').setInputFiles({ ...image, buffer: Buffer.alloc(8 * 1024 * 1024 + 1) })
  await expect(page.getByText(/^Choose a cover image no larger than/)).toBeVisible()
  await expect(page.getByText(coverLost)).toBeVisible()
  await expect(saveFailed).toBeVisible()
  await page.getByLabel('Replace cover').setInputFiles(image)
  await expect.poll(() => state.uploads.length).toBe(2)
  state.uploads[1]()
  await expect(page.getByText(coverLost)).toHaveCount(0)
  await expect(saveFailed).toHaveCount(0)
})

test('a new book keeps its PDF rejection while staff replace the PDF of another book', async ({ page, baseURL }) => {
  await editor(page, baseURL)
  await fillNewBook(page)
  await page.getByLabel('Change PDF').setInputFiles({ ...file('photo.pdf'), buffer: Buffer.from('PK renamed') })
  await page.getByRole('button', { name: 'Upload book' }).click()
  await expect(page.getByText('This file is not a PDF')).toBeVisible()
  await page.getByRole('button', { name: 'All books' }).click()
  await page.getByRole('button', { name: /^A short guide/ }).click()
  await expect(page.getByText('This file is not a PDF')).toHaveCount(0)
  await page.getByLabel('Replace file').setInputFiles(file('musk.pdf'))
  await expect(page.getByText('File replaced. The link has not changed.')).toBeVisible()
  await page.getByRole('button', { name: 'All books' }).click()
  await page.getByRole('button', { name: 'Add a book' }).click()
  await expect(page.getByText('This file is not a PDF')).toBeVisible()
  await page.getByLabel('Change PDF').setInputFiles(file('gift.pdf'))
  await expect(page.getByText('This file is not a PDF')).toHaveCount(0)
})

test.describe('plain covers', () => {
  // Phones draw several pixels per CSS pixel, which shows cuts that a standard screen hides.
  test.use({ deviceScaleFactor: 3 })

  for (const lang of ['en', 'ar'] as const) for (const width of [1440, 390]) test(`show five lines of a title with every letter in full in ${lang} at ${width} pixels`, async ({ page, baseURL }) => {
    const titles = {
      en: ['Enjoy', 'Perfume as a gift', 'A guide to choosing the right perfume oil for every happy day', 'Égypte édition '.repeat(12).trim(), 'Oud & أُصول العطر'],
      ar: ['أُصول العطر', 'أسرار العطور مع أريج الربيع', 'دليل أُصول العطور الشرقية لكل يوم من أيام الربيع وليالي الصيف والأعياد مع أبي وأُمّي', 'أُصول العطور '.repeat(12).trim(), 'أُصول العطر & Oud'],
    }[lang]
    await shop(page, baseURL, titles.map((title, i) => ({ ...gift, id: i + 1, slug: `plain-${i}`, [`title_${lang}`]: title })))
    await page.addInitScript(lang => localStorage.setItem('locale', lang), lang)
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/library')
    const covers = page.locator('.book-cover-plain')
    await expect(covers).toHaveText(titles)
    await page.evaluate(() => document.fonts.ready)
    for (const [i, cover] of (await covers.all()).entries()) {
      const shown = await cover.screenshot()
      const lines = await cover.locator('span > span').evaluate(title => {
        const box = title.getBoundingClientRect(), height = parseFloat(getComputedStyle(title).lineHeight)
        const text = title.firstChild as Text, range = document.createRange()
        const line = (at: number) => {
          range.setStart(text, at)
          range.setEnd(text, at + 1)
          const { top, bottom } = range.getBoundingClientRect()
          return Math.round((box.bottom - (top + bottom) / 2) / height - .5)
        }
        const last = line(text.length - 1)
        // Without the clipping, a letter that was cut off adds pixels. Without the lines below the fifth, any part of them that showed is gone.
        if (last >= 0) title.style.overflow = 'visible'
        else {
          const late = text.data.split('').findIndex((_, at) => line(at) < 0)
          range.setStart(text, late)
          range.setEnd(text, text.length)
          CSS.highlights.set('late', new Highlight(range))
          document.head.append(Object.assign(document.createElement('style'), { textContent: '::highlight(late) { color: transparent }' }))
        }
        return { shown: Math.round(box.height / height), hidden: Math.max(0, -last) }
      })
      if (i === 2 || i === 3) expect(lines.shown).toBe(5)
      if (i === 3) expect(lines.hidden).toBeGreaterThan(0)
      else expect(lines.hidden).toBe(0)
      expect(shown.equals(await cover.screenshot()), titles[i]).toBe(true)
    }
  })
})

test.describe('library highlights', () => {
  const title = { ar: 'من المكتبة', en: 'From the library' }
  const picks = (content: Partial<HomeLibrary> = {}) =>
    ({ type: 'library', hidden: false, content: { title, source: 'chosen', ids: [1, 99, 2], count: 4, ...content } }) satisfies HomeSection
  // The server sends the published books, newest first.
  const newest = [musk, gift, oud]

  test('staff choose and order books by keyboard, and switching to the newest ones keeps their choice', async ({ page, baseURL }) => {
    const [hero] = originalSections()
    const sections = [hero, picks()]
    let books: AdminBook[] | null = null
    let saved: HomeSection[] = []
    let answer = () => {}
    const loading = new Promise<void>(resolve => { answer = resolve })
    await shop(page, baseURL, [])
    await page.addInitScript(() => {
      localStorage.setItem('user', JSON.stringify({ id: 7, role: 'staff', permissions: ['manage_pages_and_content'] }))
      localStorage.setItem('token', JSON.stringify('fixture-staff'))
    })
    await page.route('**/api/admin/homepage**', async route => {
      const { pathname } = new URL(route.request().url())
      if (pathname.endsWith('/items')) {
        await loading
        return route.fulfill(books
          ? { json: { ok: true, data: { rows: [], reviews: [], reviewCount: 0, books } } } : { status: 503, json: { ok: false } })
      }
      // The server opens this page only in an editor that says it can show library sections.
      if (pathname.endsWith('/homepage') && route.request().headers()['x-page-sections'] !== 'library') return route.fulfill({ status: 409, json: { ok: false } })
      if (pathname.endsWith('/draft')) saved = (route.request().postDataJSON() as { sections: HomeSection[] }).sections
      return route.fulfill({ json: { ok: true, data: { revision: 1, draft: saved.length ? saved : null, published: sections } } })
    })
    await page.goto('/admin/homepage')
    await page.getByRole('button', { name: title.en }).click()
    await expect(page.getByLabel('Title · English')).toBeFocused()
    const add = page.getByLabel('Add a book')
    // Staff can already remove a book while the titles load, so each button names its position.
    await expect(page.getByRole('button', { name: 'Remove from section: Book at position 2' })).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
    answer()
    await expect(page.getByRole('alert')).toContainText('Could not load the library.')
    await expect(page.getByText('Book at position 2')).toBeVisible()
    await expect(add).toBeDisabled()
    books = newest
    await page.getByRole('button', { name: 'Retry' }).press('Enter')
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(page.getByRole('group', { name: 'Books to show' })).toBeFocused()

    await expect(page.getByText('Hidden from shoppers')).toHaveCount(1)
    await page.getByRole('button', { name: 'Remove from section: Unpublished or deleted book at position 2' }).press('Enter')
    await expect(page.getByRole('button', { name: `Remove from section: ${gift.title_en}` })).toBeFocused()
    await page.getByRole('button', { name: `Move down: ${oud.title_en}` }).press('Enter')
    await expect(page.getByRole('button', { name: `Move up: ${oud.title_en}` })).toBeFocused()
    await expect(add.getByRole('option')).toHaveText(['Choose a book', musk.title_en])
    await add.selectOption(musk.title_en)
    const source = (name: string) => page.getByRole('group', { name: 'Books to show' }).getByRole('button', { name })
    await source('Newest').click()
    await expect(add).toHaveCount(0)
    await page.getByRole('group', { name: 'Show up to' }).getByRole('button', { name: '8' }).click()
    await source('Handpicked').click()
    await page.getByRole('button', { name: 'Save draft' }).click()
    await expect(page.getByText('Draft saved.')).toBeVisible()
    expect(saved).toEqual([hero, picks({ ids: [2, 1, 3], count: 8 })])

    // Staff unpublish a book while the editor is open. The preview asks for the books again.
    books = [musk, oud]
    await page.getByRole('button', { name: 'Preview', exact: true }).click()
    const preview = page.frameLocator('iframe').getByRole('region', { name: title.en })
    await expect(preview.getByRole('heading', { level: 3 })).toHaveText([oud.title_en, musk.title_en])
    books = []
    await page.getByRole('button', { name: 'Show published' }).click()
    await expect(page.frameLocator('iframe').getByRole('heading', { level: 1 })).toBeVisible()
    await expect(preview).toHaveCount(0)

    await page.reload()
    await expect(page.getByRole('button', { name: title.en })).toContainText('Hidden while empty')
    await page.getByRole('button', { name: title.en }).click()
    await expect(page.getByText('No books are published.')).toBeVisible()

    // While the library cannot load, the list to add from is disabled and the group takes the focus instead.
    books = null
    await page.reload()
    await page.getByRole('button', { name: title.en }).click()
    await expect(page.getByRole('alert')).toContainText('Could not load the library.')
    await page.getByRole('button', { name: 'Remove from section' }).first().press('Enter')
    await page.getByRole('button', { name: 'Remove from section' }).first().press('Enter')
    await page.getByRole('button', { name: 'Remove from section' }).press('Enter')
    await expect(page.getByRole('group', { name: 'Books to show' })).toBeFocused()
    await page.getByRole('button', { name: 'Save draft' }).click()
    await expect(page.getByText('Complete the marked field.')).toBeVisible()
    await expect(page.getByRole('group', { name: 'Books to show' })).toBeFocused()
    await expect(add).toHaveAttribute('aria-invalid', 'true')
  })

  for (const locale of ['ar', 'en'] as const) test(`staff add eight books to a campaign page on a phone in ${locale}, with every control clear of the save bar`, async ({ page, baseURL }) => {
    const text = (en: string, ar: string) => locale === 'ar' ? ar : en
    const books = Array.from({ length: 9 }, (_, i) => ({ ...oud, id: 9 - i, slug: `book-${9 - i}`, title_en: `Book ${9 - i}`, title_ar: `كتاب ${9 - i}` }))
    // Two translations of one book, and two books that share a title and a language.
    Object.assign(books[1], { title_en: books[0].title_en, title_ar: books[0].title_ar, language: 'en' })
    const long = { title_en: 'A guide to the perfumes and aromatic oils of the Arabian Peninsula', title_ar: 'دليل العطور والزيوت العطرية في شبه الجزيرة العربية وتاريخها الطويل' }
    Object.assign(books[2], long)
    Object.assign(books[3], { title_en: long.title_en.replace(' ', '  '), title_ar: long.title_ar.replace(' ', '  ') })
    // The same title again, with each accent saved as a separate character.
    Object.assign(books[4], { title_en: 'Édition', title_ar: 'أصول العطور' })
    Object.assign(books[5], { title_en: 'Édition'.normalize('NFD'), title_ar: 'أصول العطور'.normalize('NFD') })
    const names = books.map(book => book[`title_${locale}`].replace(/\s+/g, ' '))
    names[0] += text(' · In Arabic', ' · بالعربية')
    names[1] += text(' · In English', ' · بالإنجليزية')
    names[2] += ' · book-7'
    for (const i of [3, 4, 5]) names[i] += ` · book-${9 - i}`
    const search = { title, description: title }
    let saved: HomeSection[] = []
    await page.setViewportSize({ width: 390, height: 700 })
    await shop(page, baseURL, [])
    await page.addInitScript(locale => {
      localStorage.setItem('locale', locale)
      localStorage.setItem('user', JSON.stringify({ id: 7, role: 'staff', permissions: ['manage_pages_and_content'] }))
      localStorage.setItem('token', JSON.stringify('fixture-staff'))
    }, locale)
    await page.route('**/api/admin/homepage/items', route => route.fulfill({ json: { ok: true, data: { rows: [], reviews: [], reviewCount: 0, books } } }))
    await page.route('**/api/admin/pages/reading**', route => {
      if (route.request().method() === 'POST') saved = (route.request().postDataJSON() as { sections: HomeSection[] }).sections
      return route.fulfill({ json: { ok: true, data: { slug: 'reading', kind: 'campaign', live: false, revision: 1, search, image: null, updated: null, publishedBy: null, draft: saved, published: null, canRestore: false } } })
    })
    await page.goto('/admin/pages/reading')
    await page.getByRole('button', { name: text('Add section', 'إضافة قسم') }).click()
    await page.getByRole('dialog').getByRole('button', { name: text('Library highlights', 'مختارات من المكتبة') }).click()
    await page.getByLabel(/^(Title|العنوان) · English$/).fill(title.en)
    await page.getByLabel(/^(Title|العنوان) · العربية$/).fill(title.ar)
    const add = page.getByLabel(text('Add a book', 'إضافة كتاب'))
    await expect(add.getByRole('option')).toHaveText([text('Choose a book', 'اختر كتابًا'), ...names])
    for (const name of names.slice(0, 8)) await add.selectOption({ label: name })
    for (const name of names.slice(0, 8)) await expect(page.getByRole('button', { name: `${text('Remove from section', 'إزالة من القسم')}: ${name}`, exact: true })).toBeVisible()
    // The address has its own line, because a long title is cut after two.
    for (const slug of ['book-7', 'book-6', 'book-5', 'book-4']) await expect(page.locator('.he-items small').getByText(slug)).toBeVisible()
    await expect(add).toBeDisabled()
    await expect(add).toContainText(text('Remove a book to add another', 'أزل كتابًا لتضيف آخر'))

    // Bring each control into view as keyboard focus does, then look for anything on top of it.
    const group = page.locator('.he-group').filter({ has: page.locator('.he-items') })
    const covered = await group.locator('button:enabled').evaluateAll(list => list.filter(el => {
      el.scrollIntoView({ block: 'nearest', behavior: 'instant' })
      const { left, top, width, height } = el.getBoundingClientRect()
      return [3, height / 2, height - 3].some(y => !el.contains(document.elementFromPoint(left + width / 2, top + y)))
    }).map(el => el.getAttribute('aria-label') ?? el.textContent))
    expect(covered).toEqual([])
    await page.getByRole('button', { name: text('Save draft', 'حفظ المسودة') }).click()
    await expect.poll(() => saved).toEqual([picks({ ids: [9, 8, 7, 6, 5, 4, 3, 2] })])
  })

  for (const [path, lang] of [['/', 'en'], ['/p/reading', 'ar']] as const) test(`shoppers open a highlighted book on ${path} and return to it`, async ({ page, baseURL }) => {
    await shop(page, baseURL, [oud, gift, musk])
    if (lang === 'ar') await page.addInitScript(() => localStorage.setItem('locale', 'ar'))
    const sections = [{ ...picks(), content: { title, place: 0, books: newest } }]
    await page.route('**/api/homepage', route => route.fulfill({ json: { ok: true, data: sections } }))
    await page.route('**/api/pages/reading', route => route.fulfill({ json: { ok: true, data: { sections, search: { title, description: title } } } }))
    await page.goto(path)
    const highlights = page.getByRole('region', { name: title[lang] })
    await expect(highlights.getByRole('heading', { level: 3 })).toHaveText(newest.map(book => book[`title_${lang}`]))
    await expect(highlights.locator('.library-language')).toHaveText(lang === 'ar' ? ['بالإنجليزية', 'بالعربية', 'بالعربية'] : ['In English', 'In Arabic', 'In Arabic'])
    await expect(highlights.getByRole('link', { name: lang === 'ar' ? 'كل الكتب' : 'All books' })).toHaveAttribute('href', '/library')
    const covers = await highlights.locator('.book-cover').evaluateAll(list => list.map(cover => cover.getBoundingClientRect()).map(({ x, y }) => ({ x, y })))
    // Three books share one row, from the right in Arabic.
    expect(new Set(covers.map(({ y }) => y)).size).toBe(1)
    expect(covers[0].x < covers[2].x).toBe(lang === 'en')

    const link = highlights.getByRole('link', { name: gift[`title_${lang}`] })
    await link.press('Enter')
    await expect(page).toHaveURL(/\/library\/perfume-as-a-gift$/)
    await expect(page.getByRole('heading', { level: 1, name: gift[`title_${lang}`] })).toBeVisible()
    await page.goBack()
    await expect(link).toBeFocused()
    await expect(link).toBeInViewport()
  })
})
