import { Router } from 'express'

const router = Router()
const API_KEY = () => process.env.GOOGLE_MAPS_API_KEY || ''

router.get('/places/autocomplete', async (req, res) => {
  const key = API_KEY()
  if (!key) { res.status(503).json({ ok: false, error: 'Maps API not configured' }); return }
  const input = String(req.query.input || '').trim()
  if (input.length < 2) { res.json({ ok: true, data: [] }); return }
  try {
    const url = `https://maps.googleapis.com/maps/api/place/autocomplete/json?input=${encodeURIComponent(input)}&language=ar&components=country:kw&key=${key}`
    const resp = await fetch(url, { signal: AbortSignal.timeout(5000) })
    const json = await resp.json() as { status: string; predictions?: Array<{ place_id: string; description: string; structured_formatting?: { main_text: string; secondary_text: string } }> }
    if (json.status !== 'OK' && json.status !== 'ZERO_RESULTS') {
      console.error('Places autocomplete error:', json.status)
      res.status(502).json({ ok: false, error: 'Maps API error' })
      return
    }
    res.json({
      ok: true,
      data: (json.predictions || []).map((p) => ({
        place_id: p.place_id,
        description: p.description,
        main_text: p.structured_formatting?.main_text || p.description,
        secondary_text: p.structured_formatting?.secondary_text || '',
      })),
    })
  } catch (e) {
    console.error('Places autocomplete failed:', e)
    res.json({ ok: true, data: [] })
  }
})

router.get('/places/details', async (req, res) => {
  const key = API_KEY()
  if (!key) { res.status(503).json({ ok: false, error: 'Maps API not configured' }); return }
  const placeId = String(req.query.place_id || '')
  if (!placeId) { res.status(400).json({ ok: false, error: 'place_id required' }); return }
  try {
    const url = `https://maps.googleapis.com/maps/api/place/details/json?place_id=${encodeURIComponent(placeId)}&fields=address_components,formatted_address,geometry&language=ar&key=${key}`
    const resp = await fetch(url, { signal: AbortSignal.timeout(5000) })
    const json = await resp.json() as { status: string; result?: { formatted_address: string; address_components?: Array<{ long_name: string; short_name: string; types: string[] }>; geometry?: { location: { lat: number; lng: number } } } }
    if (json.status !== 'OK') {
      res.status(404).json({ ok: false, error: 'Place not found' })
      return
    }
    const components = json.result?.address_components || []
    const get = (type: string) => components.find((c) => c.types.includes(type))?.long_name || ''
    res.json({
      ok: true,
      data: {
        formatted_address: json.result?.formatted_address || '',
        area: get('neighborhood') || get('sublocality_level_1') || get('locality'),
        block: get('street_number'),
        street: get('route'),
        building: get('premise'),
      },
    })
  } catch (e) {
    console.error('Places details failed:', e)
    res.status(502).json({ ok: false, error: 'Maps API error' })
  }
})

export default router
