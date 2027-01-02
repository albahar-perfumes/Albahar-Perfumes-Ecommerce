import { hasPdfEnding, pdfLimit, pdfTailLength, type DocumentChange, type DocumentLibrary } from '../../../../server/lib/productDocuments'
import { fetchApi, uploadForm } from './core'

export { documentFileChanged, documentTitleLimit, pdfLimit, productIdentity } from '../../../../server/lib/productDocuments'
export type { AdminDocument, DocumentChange, DocumentLibrary, DocumentProduct, ProductChoice, SelectedProduct } from '../../../../server/lib/productDocuments'

export type NewDocument = { title_ar: string; title_en: string; product_id?: number; product_was?: string }
export type PdfReplacement = { published: boolean; version?: string }

export function getDocuments(signal?: AbortSignal) {
  return fetchApi<DocumentLibrary>('/admin/documents', undefined, signal)
}

function fileHeaders(version?: string) {
  return version === undefined ? undefined : { 'If-Match': `"${version}"` }
}

export function changeDocument(id: number, change: DocumentChange, version?: string) {
  return fetchApi<DocumentLibrary>(`/admin/documents/${id}`, { method: 'PATCH', headers: fileHeaders(version), body: JSON.stringify(change) })
}

export function deleteDocument(id: number, version?: string) {
  return fetchApi<DocumentLibrary>(`/admin/documents/${id}`, { method: 'DELETE', headers: fileHeaders(version) })
}

/** `from` is the order the editor is showing. The server rejects the change if someone else changed it. */
export function orderProductDocuments(product: number, from: number[], to: number[], product_was?: string) {
  return fetchApi<DocumentLibrary>(`/admin/products/${product}/documents`, { method: 'PUT', body: JSON.stringify({ from, to, product_was }) })
}

/** Replaces the file of an existing document, or creates one from the given titles. */
export function uploadDocument(target: number | NewDocument, file: File, onProgress: (percent: number) => void, signal: AbortSignal, replacement?: PdfReplacement) {
  const form = new FormData()
  const creating = typeof target === 'object'
  if (creating) for (const [name, value] of Object.entries(target)) if (value !== undefined) form.set(name, String(value))
  if (!creating && replacement) {
    form.set('published_was', String(replacement.published))
    if (replacement.version !== undefined) form.set('file_version', replacement.version)
  }
  form.set('file', file)
  return uploadForm<DocumentLibrary & { id: number }>(
    creating ? '/admin/documents' : `/admin/documents/${target}/file`, creating ? 'POST' : 'PUT', form, onProgress, signal)
}

/** Reports a file the server would reject, before staff wait for it to upload. */
export async function pdfProblem(file: File) {
  if (file.size > pdfLimit) return 'size'
  if (await file.slice(0, 5).text() !== '%PDF-') return 'type'
  return hasPdfEnding(await file.slice(-pdfTailLength).text()) ? null : 'incomplete'
}
