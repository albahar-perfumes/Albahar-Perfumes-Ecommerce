import { Router } from 'express'
import { getDb } from '../db/index.js'
import { productSearchFilter, RANKED_ORDER, sanitizeSearchQuery, searchCatalog } from '../lib/search.js'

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
  const sizeFields = params.length ? 'volume, variant_id, variant_name_ar, variant_name_en'
    : `CASE WHEN NOT EXISTS (SELECT 1 FROM product_variants WHERE product_id = products.id) THEN volume END AS volume,
       NULL AS variant_id, NULL AS variant_name_ar, NULL AS variant_name_en`
  const select = `SELECT id, name_ar, name_en, slug, current_price AS price, list_price,
      ${sizeFields}, ${stock} > 0 AS available,
      CASE WHEN json_valid(images) THEN json_extract(images, '$[0]') END AS image
      FROM ${source}`
  const text = sanitizeSearchQuery(term)
  const filter = term ? await productSearchFilter(term) : { sql: '1', params: [], ranked: undefined }
  const rows = getDb().prepare(`${select} WHERE (${filter.sql})
    ${filter.ranked ? RANKED_ORDER : 'ORDER BY (instr(lower(name_en),lower(?)) OR instr(name_ar,?)) DESC, id DESC'} LIMIT 8`)
    .all(...params, ...filter.params, ...(filter.ranked ? [filter.ranked] : [text, text])) as Record<string, unknown>[]
  const data = rows.map(({ available, ...item }) => ({ ...item, in_stock: available === 1 }))
  res.json({ ok: true, data })
})

export default router
