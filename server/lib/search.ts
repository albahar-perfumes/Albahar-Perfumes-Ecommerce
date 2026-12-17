import { searchProducts } from './elasticsearch.js'

export function sanitizeSearchQuery(q: string): string {
  return q.replace(/[^\w\s\u0600-\u06FF\u00C0-\u024F]/g, ' ').trim().replace(/\s+/g, ' ')
}

export async function productSearchFilter(query: string) {
  const term = sanitizeSearchQuery(query)
  if (!term) return { sql: '0', params: [] }
  const ids = await searchProducts(term)
  if (ids !== null) {
    return { sql: ids.length ? `products.id IN (${ids.map(() => '?').join(',')})` : '0', params: ids }
  }
  // Search the local catalogue when no index is available. instr treats underscores literally.
  return {
    sql: `instr(lower(products.name_ar || ' ' || products.name_en || ' ' || coalesce(products.tags, '') || ' ' ||
      coalesce(products.description_ar, '') || ' ' || coalesce(products.description_en, '')), lower(?)) > 0
      OR instr(lower(products.sku), lower(?)) > 0`,
    params: [term, query.trim()],
  }
}
