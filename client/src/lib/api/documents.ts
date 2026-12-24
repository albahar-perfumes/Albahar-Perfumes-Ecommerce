import { hasPdfEnding, pdfLimit, pdfTailLength, type DocumentChange, type DocumentLibrary } from '../../../../server/lib/productDocuments'
import { fetchApi, uploadForm } from './core'

export { documentTitleLimit, pdfLimit } from '../../../../server/lib/productDocuments'
export type { AdminDocument, DocumentChange, DocumentLibrary, DocumentProduct } from '../../../../server/lib/productDocuments'

export type NewDocument = { title_ar: string; title_en: string; product_id?: number }

export function getDocuments(signal?: AbortSignal) {
  return fetchApi<DocumentLibrary>('/admin/documents', undefined, signal)
}

export function changeDocument(id: number, change: DocumentChange) {
  return fetchApi<DocumentLibrary>(`/admin/documents/${id}`, { method: 'PATCH', body: JSON.stringify(change) })
}

export function deleteDocument(id: number) {
  return fetchApi<DocumentLibrary>(`/admin/documents/${id}`, { method: 'DELETE' })
}

/** `from` is the order the editor is showing. The server rejects the change if someone else changed it. */
export function orderProductDocuments(product: number, from: number[], to: number[]) {
  return fetchApi<DocumentLibrary>(`/admin/products/${product}/documents`, { method: 'PUT', body: JSON.stringify({ from, to }) })
}

/** Replaces the file of an existing document, or creates one from the given titles. */
export function uploadDocument(target: number | NewDocument, file: File, onProgress: (percent: number) => void, signal: AbortSignal) {
  const form = new FormData()
  const creating = typeof target === 'object'
  if (creating) for (const [name, value] of Object.entries(target)) if (value !== undefined) form.set(name, String(value))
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
