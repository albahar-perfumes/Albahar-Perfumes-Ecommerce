import { Router } from 'express'

const router = Router()
const NOMINATIM = 'https://nominatim.openstreetmap.org'

router.get('/places/autocomplete', async (req, res) => {
  const input = String(req.query.input || '').trim()
  if (input.length < 2) { res.json({ ok: true, data: [] }); return }
  try {
    const url = `${NOMINATIM}/search?q=${encodeURIComponent(input)}&format=json&countrycodes=kw&addressdetails=1&limit=5&accept-language=ar`
    const resp = await fetch(url, {
      signal: AbortSignal.timeout(5000),
      headers: { 'User-Agent': 'AlBaharPerfumes/1.0' },
    })
    const json = await resp.json() as Array<{ place_id: number; display_name: string; address: Record<string, string>; lat: string; lon: string }>
    res.json({
      ok: true,
      data: (json || []).map((p) => ({
        place_id: String(p.place_id),
        description: p.display_name,
        address: p.address,
        lat: p.lat,
        lon: p.lon,
      })),
    })
  } catch {
    res.json({ ok: true, data: [] })
  }
})

router.get('/places/details', async (req, res) => {
  const placeId = String(req.query.place_id || '')
  if (!placeId) { res.status(400).json({ ok: false, error: 'place_id required' }); return }
  try {
    const url = `${NOMINATIM}/lookup?osm_ids=N${placeId}&format=json&addressdetails=1&accept-language=ar`
    const resp = await fetch(url, {
      signal: AbortSignal.timeout(5000),
      headers: { 'User-Agent': 'AlBaharPerfumes/1.0' },
    })
    const json = await resp.json() as Array<{ display_name: string; address: Record<string, string> }>
    const data = json?.[0]
    if (!data) { res.status(404).json({ ok: false, error: 'Place not found' }); return }
    const addr = data.address || {}
    res.json({
      ok: true,
      data: {
        formatted_address: data.display_name || '',
        area: addr.suburb || addr.neighbourhood || addr.city_district || addr.city || addr.town || '',
        block: addr.house_number || '',
        street: addr.road || addr.pedestrian || '',
        building: addr.building || '',
      },
    })
  } catch {
    res.status(502).json({ ok: false, error: 'Geocoding error' })
  }
})

export default router
