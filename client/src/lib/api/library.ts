import type { AdminBook, BookChange, LibraryBook } from '../../../../server/lib/library'
import { fetchApi, uploadForm } from './core'
import type { PdfReplacement } from './documents'

export { bookData, bookDescriptionLimit, bookFile, bookPath, coverLimit, coverMissing } from '../../../../server/lib/library'
export type { AdminBook, BookChange, BookLanguage, LibraryBook } from '../../../../server/lib/library'

type Books = { books: AdminBook[] }
export type NewBook = Required<Omit<BookChange, 'published' | 'cover'>> & { cover?: string }

export function getLibrary(signal?: AbortSignal) {
  return fetchApi<LibraryBook[]>('/library', undefined, signal)
}

export function getBooks(signal?: AbortSignal) {
  return fetchApi<Books>('/admin/library', undefined, signal)
}

function fileHeaders(book: AdminBook) {
  return { 'If-Match': `"${book.file_version}"` }
}

export function changeBook(book: AdminBook, change: BookChange) {
  return fetchApi<Books>(`/admin/library/${book.id}`, { method: 'PATCH', headers: change.published ? fileHeaders(book) : undefined, body: JSON.stringify(change) })
}

export function deleteBook(book: AdminBook) {
  return fetchApi<Books>(`/admin/library/${book.id}`, { method: 'DELETE', headers: fileHeaders(book) })
}

/** `from` is the order the editor is showing. The server rejects the change if someone else changed it. */
export function orderBooks(from: number[], to: number[]) {
  return fetchApi<Books>('/admin/library/order', { method: 'PUT', body: JSON.stringify({ from, to }) })
}

/** Returns the stored file name, to save with the book. */
export function uploadCover(file: File, onProgress: (percent: number) => void, signal: AbortSignal) {
  const form = new FormData()
  form.set('file', file)
  return uploadForm<string>('/admin/library/cover', 'POST', form, onProgress, signal)
}

/** Replaces the PDF of an existing book, or creates an unpublished book with the given details. */
export function uploadBook(target: number | NewBook, file: File, onProgress: (percent: number) => void, signal: AbortSignal, replacement?: PdfReplacement) {
  const form = new FormData()
  const creating = typeof target === 'object'
  if (creating) for (const [name, value] of Object.entries(target)) if (value) form.set(name, value)
  if (!creating && replacement) {
    form.set('published_was', String(replacement.published))
    if (replacement.version !== undefined) form.set('file_version', replacement.version)
  }
  form.set('file', file)
  return uploadForm<Books & { id: number }>(creating ? '/admin/library' : `/admin/library/${target}/file`, creating ? 'POST' : 'PUT', form, onProgress, signal)
}
