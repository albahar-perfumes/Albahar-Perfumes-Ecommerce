import { createHash, randomUUID } from 'node:crypto'
import { Router, type Request, type Response } from 'express'
import { z } from 'zod'
import { getDb } from '../db/index.js'
import { auditDocuments } from '../lib/audit.js'
import { receivePdf, removePdf, sendPdf } from '../lib/pdfStorage.js'
import { documentFileChanged, documentTitleLimit, productIdentity, type DocumentLibrary, type DocumentProduct, type ProductChoice } from '../lib/productDocuments.js'
import { currentPermissions, requirePermission } from '../middleware/auth.js'

type DocumentRow = { id: number; public_id: string; title_ar: string; title_en: string; file_key: string; size: number; published: number }

export const documentTitle = z.string().trim().max(documentTitleLimit).regex(/[^\s\p{Cf}]/u)
const idList = z.array(z.number().int().positive()).max(1000).refine(list => new Set(list).size === list.length)
const choices = z.array(z.object({ id: z.number().int().positive(), product_was: z.string() }))
  .max(1000).refine(list => new Set(list.map(p => p.id)).size === list.length)
const creation = z.object({
  title_ar: documentTitle, title_en: documentTitle, product_id: z.coerce.number().int().positive().optional(), product_was: z.string().optional(),
})
const change = z.object({ title_ar: documentTitle, title_en: documentTitle, published: z.boolean(), add: z.union([idList, choices]), remove: idList }).strict().partial()
const productOrder = z.object({ from: idList, to: idList, product_was: z.string().optional() }).strict()

function findDocument(id: unknown) {
  return getDb().prepare('SELECT * FROM product_documents WHERE id = ?').get(Number(id)) as DocumentRow | undefined
}
// Each upload gets a new random key, even when the size and timestamp are unchanged.
function fileVersion(key: string) {
  return createHash('sha256').update(key).digest('base64url')
}
function fileChanged(req: Request, row: DocumentRow) {
  const seen = req.get('If-Match')
  const uploaded = req.method === 'PUT' ? req.body.file_version : undefined
  const version = fileVersion(row.file_key)
  return (seen !== undefined && seen !== `"${version}"`) || (uploaded !== undefined && uploaded !== version)
}
/** Library books keep their PDFs in the same folder, so an upload to either list must know the files of both. */
export function storedKeys() {
  return getDb().prepare('SELECT file_key FROM product_documents UNION ALL SELECT file_key FROM library_books').pluck().all() as string[]
}
function linkedDocuments(product: number) {
  return getDb().prepare('SELECT document_id FROM product_document_links WHERE product_id = ? ORDER BY position, document_id')
    .pluck().all(product) as number[]
}
function known(table: 'products' | 'product_documents', list: number[]) {
  const count = getDb().prepare(`SELECT count(*) FROM ${table} WHERE id IN (SELECT value FROM json_each(?))`).pluck().get(JSON.stringify(list))
  return count === list.length
}
// Check the original selection under the same write lock as the link. Older callers send only IDs.
function productChanged(id: number, expected: string) {
  const current = getDb().prepare<[number], ProductChoice>(
    'SELECT id, sku, name_ar, name_en FROM products WHERE id = ?').get(id)
  return !current || productIdentity(current) !== expected
}
function link(document: number, product: number) {
  return getDb().prepare(`INSERT OR IGNORE INTO product_document_links (product_id, document_id, position)
    SELECT ?, ?, coalesce(max(position), -1) + 1 FROM product_document_links WHERE product_id = ?`).run(product, document, product).changes
}
// In WAL mode the default setting can lose the last commits in a power cut. A lost
// replacement would point at the file it had just removed, so sync before returning.
export function durably<T>(write: () => T) {
  const db = getDb()
  const previous = db.pragma('synchronous', { simple: true })
  db.pragma('synchronous = FULL')
  try {
    return db.transaction(write).immediate()
  } finally {
    // The write may already be saved here, so a failure must not look like a failed write.
    try { db.pragma(`synchronous = ${previous}`) } catch (error) { console.error('Could not restore the sync setting', error) }
  }
}
function library(): DocumentLibrary {
  const db = getDb()
  const documents = db.prepare('SELECT id, public_id, title_ar, title_en, file_key, size, published FROM product_documents ORDER BY id DESC')
    .all() as DocumentRow[]
  const products = db.prepare(`SELECT id, sku, name_ar, name_en, images, (SELECT json_group_array(document_id ORDER BY position, document_id)
    FROM product_document_links WHERE product_id = products.id) AS documents FROM products ORDER BY name_en`)
    .all() as (Omit<DocumentProduct, 'documents'> & { documents: string })[]
  return {
    documents: documents.map(({ file_key, ...d }) => ({ ...d, file_version: fileVersion(file_key), published: d.published === 1 })),
    products: products.map(p => ({ ...p, documents: JSON.parse(p.documents) })),
  }
}
function reply(res: Response) {
  res.set('Cache-Control', 'private, no-store').json({ ok: true, data: library() })
}
export function asFile(req: Request, row?: Pick<DocumentRow, 'file_key' | 'title_ar' | 'title_en'>) {
  return row && { key: row.file_key, title: req.query.lang === 'en' ? row.title_en : row.title_ar }
}

export const documents = Router()
documents.get('/documents/:id', sendPdf(req => asFile(req,
  getDb().prepare('SELECT * FROM product_documents WHERE public_id = ? AND published = 1').get(req.params.id) as DocumentRow | undefined)))

export const adminDocuments = Router()
const permission = 'manage_documents_and_library'
export const manageDocuments = requirePermission(permission)

// The owner can revoke access while a file is still uploading.
export function refused(req: Request) {
  const permissions = currentPermissions(req.user!)
  if (!permissions) return { status: 401, error: 'Unauthorized' }
  return permissions.includes(permission) ? null : { status: 403, error: 'Forbidden' }
}

adminDocuments.get('/documents', manageDocuments, (_req, res) => reply(res))

// Lets staff check a document before it is published. One request per view keeps it within the admin rate limit.
adminDocuments.get('/documents/:id/file', manageDocuments, sendPdf(req => asFile(req, findDocument(req.params.id)), { ranges: false }))

adminDocuments.post('/documents', manageDocuments, receivePdf(storedKeys, (req, pdf) => {
  const parsed = creation.safeParse(req.body)
  if (!parsed.success) return { status: 422, error: 'Enter a title in Arabic and English' }
  const { title_ar, title_en, product_id, product_was } = parsed.data
  const db = getDb()
  return durably(() => {
    const denied = refused(req)
    if (denied) return denied
    if (product_id) {
      if (product_was !== undefined && productChanged(product_id, product_was)) return { status: 409, error: 'Product changed' }
      if (product_was === undefined && !known('products', [product_id])) return { status: 404, error: 'Product not found' }
    }
    const actor = req.user!.id
    const id = Number(db.prepare(`INSERT INTO product_documents (public_id, title_ar, title_en, file_key, size, created_by)
      VALUES (?, ?, ?, ?, ?, ?)`).run(randomUUID(), title_ar, title_en, pdf.key, pdf.size, actor).lastInsertRowid)
    if (product_id) link(id, product_id)
    auditDocuments(actor, 'product_document', id, 'create', { title_ar, title_en, size: pdf.size, product_id })
    return { data: { ...library(), id } }
  })
}))

adminDocuments.put('/documents/:id/file', manageDocuments, receivePdf(storedKeys, (req, pdf) => {
  const db = getDb()
  return durably(() => {
    const denied = refused(req)
    if (denied) return denied
    const row = findDocument(req.params.id)
    if (!row) return { status: 404, error: 'Document not found' }
    if (fileChanged(req, row)) return { status: 409, error: documentFileChanged }
    if (row.published && req.body.published_was !== 'true') return { status: 409, error: 'PDF published' }
    db.prepare("UPDATE product_documents SET file_key = ?, size = ?, updated_at = datetime('now') WHERE id = ?").run(pdf.key, pdf.size, row.id)
    auditDocuments(req.user!.id, 'product_document', row.id, 'replace_file', { from_size: row.size, to_size: pdf.size })
    return { data: { ...library(), id: row.id }, replaced: row.file_key }
  })
}))

adminDocuments.patch('/documents/:id', manageDocuments, (req, res) => {
  const parsed = change.safeParse(req.body)
  if (!parsed.success) return void res.status(422).json({ ok: false, error: 'Invalid document' })
  const { add: selected = [], remove = [], published, ...titles } = parsed.data
  const add = selected.map(p => typeof p === 'number' ? p : p.id)
  const db = getDb()
  const error = durably(() => {
    const row = findDocument(req.params.id)
    if (!row) return { status: 404, message: 'Document not found' }
    if (published && fileChanged(req, row)) return { status: 409, message: documentFileChanged }
    if (selected.some(p => typeof p !== 'number' && productChanged(p.id, p.product_was))) return { status: 409, message: 'Selected product changed' }
    if (!known('products', add)) return { status: 409, message: 'Product not found' }
    const actor = req.user!.id
    const next = { ...row, ...titles, published: published === undefined ? row.published : Number(published) }
    db.prepare(`UPDATE product_documents SET title_ar = @title_ar, title_en = @title_en, published = @published,
      updated_at = datetime('now') WHERE id = @id`).run(next)
    if (next.title_ar !== row.title_ar || next.title_en !== row.title_en) {
      auditDocuments(actor, 'product_document', row.id, 'rename', {
        from: { ar: row.title_ar, en: row.title_en }, to: { ar: next.title_ar, en: next.title_en },
      })
    }
    if (next.published !== row.published) auditDocuments(actor, 'product_document', row.id, next.published ? 'publish' : 'unpublish')
    const unlink = db.prepare('DELETE FROM product_document_links WHERE product_id = ? AND document_id = ?')
    const removed = remove.filter(product => unlink.run(product, row.id).changes)
    const added = add.filter(product => link(row.id, product))
    if (added.length || removed.length) auditDocuments(actor, 'product_document', row.id, 'change_products', { added, removed })
  })
  if (error) return void res.status(error.status).json({ ok: false, error: error.message })
  reply(res)
})

adminDocuments.delete('/documents/:id', manageDocuments, async (req, res) => {
  const db = getDb()
  const removed = durably(() => {
    const row = findDocument(req.params.id)
    if (!row) return
    if (fileChanged(req, row)) return { error: documentFileChanged }
    const products = db.prepare('SELECT product_id FROM product_document_links WHERE document_id = ?').pluck().all(row.id)
    db.prepare('DELETE FROM product_documents WHERE id = ?').run(row.id)
    auditDocuments(req.user!.id, 'product_document', row.id, 'delete', { title_ar: row.title_ar, title_en: row.title_en, products })
    return row
  })
  if (!removed) return void res.status(404).json({ ok: false, error: 'Document not found' })
  if ('error' in removed) return void res.status(409).json({ ok: false, error: removed.error })
  await removePdf(removed.file_key)
  reply(res)
})

// `from` is the list the editor last saw. It stops one editor from undoing another's change.
adminDocuments.put('/products/:id/documents', manageDocuments, (req, res) => {
  const parsed = productOrder.safeParse(req.body)
  if (!parsed.success) return void res.status(422).json({ ok: false, error: 'Invalid documents' })
  const { from, to, product_was } = parsed.data
  const product = Number(req.params.id)
  const db = getDb()
  const error = durably(() => {
    if (product_was !== undefined && to.some(id => !from.includes(id)) && productChanged(product, product_was)) return 'Product changed'
    if (!known('products', [product]) || !known('product_documents', to)) return 'Documents changed'
    if (JSON.stringify(linkedDocuments(product)) !== JSON.stringify(from)) return 'Documents changed'
    db.prepare('DELETE FROM product_document_links WHERE product_id = ?').run(product)
    for (const id of to) link(id, product)
    if (JSON.stringify(from) !== JSON.stringify(to)) auditDocuments(req.user!.id, 'product', product, 'change', { from, to })
  })
  if (error) return void res.status(409).json({ ok: false, error })
  reply(res)
})
