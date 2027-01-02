import { createHash } from 'node:crypto'
import { Router, type Request, type Response } from 'express'
import { z } from 'zod'
import { getDb } from '../db/index.js'
import { auditLibrary } from '../lib/audit.js'
import { coverExists, receiveCover } from '../lib/bookCovers.js'
import { bookDescriptionLimit, coverMissing, type AdminBook, type LibraryBook } from '../lib/library.js'
import { receivePdf, removePdf, sendPdf } from '../lib/pdfStorage.js'
import { asFile, documentTitle, durably, manageDocuments, refused, storedKeys } from './documents.js'

type BookRow = LibraryBook & { id: number; file_key: string; published: number; updated_at: string }

const description = z.string().trim().max(bookDescriptionLimit).regex(/[^\s\p{Cf}]/u)
const fields = z.object({
  title_ar: documentTitle, title_en: documentTitle, description_ar: description, description_en: description,
  language: z.enum(['ar', 'en']),
})
// A form sends no cover as an empty field.
const created = fields.extend({ cover: z.string().optional().transform(name => name || null) }).strict()
const change = fields.extend({ cover: z.string().nullable(), published: z.boolean() }).partial().strict()
// The whole library, which has no size limit of its own.
const books = z.array(z.number().int().positive()).refine(list => new Set(list).size === list.length)
const order = z.object({ from: books, to: books }).strict()
const publicColumns = 'slug, title_ar, title_en, description_ar, description_en, language, cover, size'

export function publishedBooks() {
  return getDb().prepare(`SELECT ${publicColumns} FROM library_books WHERE published = 1 ORDER BY position, id`).all() as LibraryBook[]
}
export function publishedBook(slug: string) {
  return getDb().prepare('SELECT * FROM library_books WHERE slug = ? AND published = 1').get(slug) as BookRow | undefined
}

function findBook(id: unknown) {
  return getDb().prepare('SELECT * FROM library_books WHERE id = ?').get(Number(id)) as BookRow | undefined
}
// Each upload has its own key, even when two PDFs have the same size. Keep the storage name out of the list.
function fileVersion(key: string) {
  return createHash('sha256').update(key).digest('base64url')
}
function fileChanged(req: Request, row: BookRow) {
  const seen = req.get('If-Match')
  const uploaded = req.method === 'PUT' ? req.body.file_version : undefined
  const version = fileVersion(row.file_key)
  return (seen !== undefined && seen !== `"${version}"`) || (uploaded !== undefined && uploaded !== version)
}
function allBooks(): AdminBook[] {
  const rows = getDb().prepare(`SELECT id, published, file_key, ${publicColumns} FROM library_books ORDER BY position, id`)
    .all() as Omit<BookRow, 'updated_at'>[]
  return rows.map(({ file_key, ...book }) => ({ ...book, file_version: fileVersion(file_key), published: book.published === 1 }))
}
function bookIds() {
  return getDb().prepare('SELECT id FROM library_books ORDER BY position, id').pluck().all() as number[]
}
function covers() {
  return getDb().prepare('SELECT cover FROM library_books WHERE cover IS NOT NULL').pluck().all() as string[]
}
/** Reserves the address of a new book. It stays the same when staff rename the book, so shared links keep working,
 * and no later book gets it, so the link of a deleted book keeps showing "Page Not Found". */
function freeSlug(title: string) {
  const base = title.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-')
    .slice(0, 80).replace(/^-+|-+$/g, '') || 'book'
  const reserve = getDb().prepare('INSERT OR IGNORE INTO library_slugs (slug) VALUES (?)')
  let slug = base
  for (let n = 2; !reserve.run(slug).changes; n++) slug = `${base}-${n}`
  return slug
}
function reply(res: Response) {
  res.set('Cache-Control', 'private, no-store').json({ ok: true, data: { books: allBooks() } })
}

export const library = Router()
library.get('/api/library', (_req, res) => {
  res.set('Cache-Control', 'no-cache').json({ ok: true, data: publishedBooks() })
})
library.get('/documents/library/:slug', sendPdf(req => asFile(req, publishedBook(String(req.params.slug)))))

export const adminLibrary = Router()

adminLibrary.get('/library', manageDocuments, (_req, res) => reply(res))
adminLibrary.get('/library/:id/file', manageDocuments, sendPdf(req => asFile(req, findBook(req.params.id)), { ranges: false }))
adminLibrary.post('/library/cover', manageDocuments, receiveCover(covers))

adminLibrary.post('/library', manageDocuments, receivePdf(storedKeys, (req, pdf) => {
  const parsed = created.safeParse(req.body)
  if (!parsed.success) return { status: 422, error: 'Enter a title and description in Arabic and English' }
  const book = parsed.data
  if (book.cover !== null && !coverExists(book.cover)) return { status: 422, error: coverMissing }
  return durably(() => {
    const denied = refused(req)
    if (denied) return denied
    const actor = req.user!.id
    const id = Number(getDb().prepare(`INSERT INTO library_books
      (slug, title_ar, title_en, description_ar, description_en, language, cover, file_key, size, position, created_by)
      SELECT @slug, @title_ar, @title_en, @description_ar, @description_en, @language, @cover, @key, @size, coalesce(max(position), -1) + 1, @actor
      FROM library_books`).run({ ...book, ...pdf, actor, slug: freeSlug(book.title_en) }).lastInsertRowid)
    auditLibrary(actor, id, 'create', { ...book, size: pdf.size })
    return { data: { books: allBooks(), id } }
  })
}))

adminLibrary.put('/library/:id/file', manageDocuments, receivePdf(storedKeys, (req, pdf) => durably(() => {
  const denied = refused(req)
  if (denied) return denied
  const row = findBook(req.params.id)
  if (!row) return { status: 404, error: 'Book not found' }
  if (row.published && req.body.published_was !== 'true') return { status: 409, error: 'PDF published' }
  if (fileChanged(req, row)) return { status: 409, error: 'Book PDF changed' }
  getDb().prepare("UPDATE library_books SET file_key = ?, size = ?, updated_at = datetime('now') WHERE id = ?").run(pdf.key, pdf.size, row.id)
  auditLibrary(req.user!.id, row.id, 'replace_file', { from_size: row.size, to_size: pdf.size })
  return { data: { books: allBooks(), id: row.id }, replaced: row.file_key }
})))

// `from` is the order the editor last saw. It stops one editor from undoing another's change.
adminLibrary.put('/library/order', manageDocuments, (req, res) => {
  const parsed = order.safeParse(req.body)
  if (!parsed.success) return void res.status(422).json({ ok: false, error: 'Invalid order' })
  const { from, to } = parsed.data
  const saved = durably(() => {
    if (JSON.stringify(bookIds()) !== JSON.stringify(from)) return false
    if (to.length !== from.length || !to.every(id => from.includes(id))) return false
    const move = getDb().prepare('UPDATE library_books SET position = ? WHERE id = ?')
    to.forEach((id, position) => move.run(position, id))
    // The order belongs to the whole library, so no single book is named.
    if (JSON.stringify(from) !== JSON.stringify(to)) auditLibrary(req.user!.id, 0, 'reorder', { from, to })
    return true
  })
  if (!saved) return void res.status(409).json({ ok: false, error: 'Library changed' })
  reply(res)
})

adminLibrary.patch('/library/:id', manageDocuments, (req, res) => {
  const parsed = change.safeParse(req.body)
  if (!parsed.success) return void res.status(422).json({ ok: false, error: 'Invalid book' })
  const { published, ...details } = parsed.data
  const found = durably(() => {
    const row = findBook(req.params.id)
    if (!row) return 404
    if (published && fileChanged(req, row)) return 409
    if (details.cover && details.cover !== row.cover && !coverExists(details.cover)) return 422
    const next = { ...row, ...details, published: published === undefined ? row.published : Number(published) }
    getDb().prepare(`UPDATE library_books SET title_ar = @title_ar, title_en = @title_en, description_ar = @description_ar,
      description_en = @description_en, language = @language, cover = @cover, published = @published, updated_at = datetime('now')
      WHERE id = @id`).run(next)
    const changed = (Object.keys(details) as (keyof typeof details)[]).filter(key => next[key] !== row[key])
    if (changed.length) {
      auditLibrary(req.user!.id, row.id, 'edit', Object.fromEntries(changed.map(key => [key, { from: row[key], to: next[key] }])))
    }
    if (next.published !== row.published) auditLibrary(req.user!.id, row.id, next.published ? 'publish' : 'unpublish')
    return 200
  })
  if (found === 409) return void res.status(409).json({ ok: false, error: 'Book PDF changed' })
  if (found !== 200) return void res.status(found).json({ ok: false, error: found === 404 ? 'Book not found' : coverMissing })
  reply(res)
})

adminLibrary.delete('/library/:id', manageDocuments, async (req, res) => {
  const removed = durably(() => {
    const row = findBook(req.params.id)
    if (!row) return
    if (fileChanged(req, row)) return 409
    getDb().prepare('DELETE FROM library_books WHERE id = ?').run(row.id)
    auditLibrary(req.user!.id, row.id, 'delete', { slug: row.slug, title_ar: row.title_ar, title_en: row.title_en })
    return row
  })
  if (!removed) return void res.status(404).json({ ok: false, error: 'Book not found' })
  if (removed === 409) return void res.status(409).json({ ok: false, error: 'Book PDF changed' })
  await removePdf(removed.file_key)
  reply(res)
})
