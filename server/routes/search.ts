import { Router } from 'express'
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
    res.json({ ok: true, data: [] })
    return
  }
  res.json({ ok: true, data: suggestions })
})

export default router
