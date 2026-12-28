import { writeFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test'
import type { AdminBook } from '../src/lib/api/library'

const oud: AdminBook = { id: 1, slug: 'oud', title_ar: 'العود من الشجرة إلى المجمر', title_en: 'Oud from tree to incense burner',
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
