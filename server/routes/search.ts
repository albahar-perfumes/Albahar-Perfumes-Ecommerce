import { Router } from 'express'
import { getDb } from '../db/index.js'
import { productSearchFilter, sanitizeSearchQuery, searchCatalog } from '../lib/search.js'
import { suggestProducts } from '../lib/elasticsearch.js'

const router = Router()

router.get('/search/suggest', async (req, res) => {
  const q = String(req.query.q || '').trim()
  if (!q || q.length < 2) {
    res.json({ ok: true, data: [] })
    return
  }
  const sanitized = sanitizeSearchQuery(q)
  if (!sanitized || sanitized.length < 2) {
    res.json({ ok: true, data: [] })
    return
  }
  const { source, term, stock, params } = searchCatalog(q)
  const sizeFields = params.length ? 'variant_id, variant_name_ar, variant_name_en'
    : 'NULL AS variant_id, NULL AS variant_name_ar, NULL AS variant_name_en'
  const select = `SELECT id, name_ar, name_en, slug, volume, current_price AS price, list_price,
      ${sizeFields}, ${stock} > 0 AS available,
      CASE WHEN json_valid(images) THEN json_extract(images, '$[0]') END AS image
      FROM ${source}`
  const text = sanitizeSearchQuery(term)
  const suggestions = text && !params.length ? await suggestProducts(text) : null
  const filter = suggestions?.length ? { sql: `slug IN (${suggestions.map(() => '?').join(',')})`, params: suggestions.map(s => s.slug) }
    : term ? await productSearchFilter(term) : { sql: '1', params: [] }
  const rows = getDb().prepare(`${select} WHERE (${filter.sql})
    ORDER BY (instr(lower(name_en),lower(?)) OR instr(name_ar,?)) DESC, id DESC LIMIT 8`)
    .all(...params, ...filter.params, text, text) as Record<string, unknown>[]
  const data = rows.map(({ available, ...item }) => ({ ...item, in_stock: available === 1 }))
  res.json({ ok: true, data })
})

export default router
