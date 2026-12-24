// The admin imports this file too, so keep it free of server dependencies.
export const pdfLimit = 15 * 1024 * 1024
export const documentTitleLimit = 200
export const pdfTailLength = 1024

/**
 * A finished PDF ends with the position of its index. A cut-off file has none, or only the 0 that
 * web-optimised files hold near the start. An edited PDF keeps its earlier ending, so nothing may follow the last one.
 */
export function hasPdfEnding(tail: string) {
  return /startxref\s+0*[1-9]\d*\s+%%EOF[\s\0]*$/.test(tail)
}

/** A published document on a product page. `id` is the public link ID. */
export type ProductDocument = { id: string; title_ar: string; title_en: string; size: number }

export type AdminDocument = { id: number; public_id: string; title_ar: string; title_en: string; size: number; published: boolean }

/** `documents` holds document IDs in the order the product page shows them. */
export type DocumentProduct = { id: number; name_ar: string; name_en: string; images: string | null; documents: number[] }

export type DocumentLibrary = { documents: AdminDocument[]; products: DocumentProduct[] }

export type DocumentChange = Partial<{ title_ar: string; title_en: string; published: boolean; add: number[]; remove: number[] }>
