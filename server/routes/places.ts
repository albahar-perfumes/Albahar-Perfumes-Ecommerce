import { Router } from 'express'

const router = Router()
const NOMINATIM = process.env.NOMINATIM_URL || 'https://nominatim.openstreetmap.org'
let nextLookup = 0

const searchCache = new Map<string, { data: unknown; ts: number }>()
const CACHE_TTL = 120_000

router.get('/places/search', async (req, res) => {
  const input = String(req.query.input || '').trim()
  if (input.length < 2) { res.json({ ok: true, data: [] }); return }

  const lang = req.query.lang === 'en' ? 'en' : 'ar'
  const cacheKey = `${lang}:${input.toLowerCase()}`
  const cached = searchCache.get(cacheKey)
  if (cached && Date.now() - cached.ts < CACHE_TTL) {
    res.json(cached.data)
    return
  }

  if (Date.now() < nextLookup) {
    res.set('Retry-After', '1').status(429).json({ ok: false, data: [] })
    return
  }
  nextLookup = Date.now() + 1000
  try {
    const url = `${NOMINATIM}/search?q=${encodeURIComponent(input)}&format=json&countrycodes=kw&addressdetails=1&limit=5&accept-language=${lang}`
    const resp = await fetch(url, {
      signal: AbortSignal.timeout(8000),
      headers: { 'User-Agent': 'AlBaharPerfumes/1.0' },
    })
    if (!resp.ok) {
      if (cached) { res.json(cached.data); return }
      res.json({ ok: true, data: [] })
      return
    }
    const json = await resp.json() as Array<{ place_id: number; display_name: string; address: Record<string, string>; lat: string; lon: string }>
    const data = {
      ok: true as const,
      data: (json || []).map((p) => ({
        place_id: String(p.place_id),
        description: p.display_name,
        address: p.address,
        lat: p.lat,
        lon: p.lon,
      })),
    }
    searchCache.set(cacheKey, { data, ts: Date.now() })
    if (searchCache.size > 500) {
      const firstKey = searchCache.keys().next().value as string
      searchCache.delete(firstKey)
    }
    res.json(data)
  } catch {
    if (cached) { res.json(cached.data); return }
    res.json({ ok: true, data: [] })
  }
})

setInterval(() => {
  const cutoff = Date.now() - CACHE_TTL
  for (const [k, v] of searchCache) if (v.ts < cutoff) searchCache.delete(k)
}, 60_000).unref()

export default router
