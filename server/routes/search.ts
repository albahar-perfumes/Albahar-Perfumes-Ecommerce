import { Router } from 'express'
import { getDb } from '../db/index.js'
import { sanitizeSearchQuery } from '../lib/search.js'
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
  const suggestions = await suggestProducts(sanitized)
  if (suggestions === null) {
    const data = getDb().prepare(`SELECT name_ar, name_en, slug, price,
      CASE WHEN json_valid(images) THEN json_extract(images, '$[0]') END AS image
      FROM products WHERE instr(lower(name_en), lower(?)) OR instr(name_ar, ?)
      ORDER BY id DESC LIMIT 8`).all(sanitized, sanitized)
    res.json({ ok: true, data })
    return
  }
  res.json({ ok: true, data: suggestions })
})

export default router
