import { createHmac } from 'node:crypto'

const ARMADA_BASE = 'https://api.armadadelivery.com'
const ARMADA_API_KEY = process.env.ARMADA_API_KEY || ''
const ARMADA_API_SECRET = process.env.ARMADA_API_SECRET || ''

const BRANCHES = {
  fahad: process.env.ARMADA_BRANCH_FAHAD || '',
  qurain: process.env.ARMADA_BRANCH_QURAIN || '',
  bneid: process.env.ARMADA_BRANCH_BNEID || '',
} as const

export type BranchKey = keyof typeof BRANCHES

export function getBranches() {
  return [
    { key: 'fahad' as const, name: 'Fahad Al Ahmad', id: BRANCHES.fahad },
    { key: 'qurain' as const, name: 'Qurain', id: BRANCHES.qurain },
    { key: 'bneid' as const, name: 'Bneid Al Qar', id: BRANCHES.bneid },
  ]
}

function sign(method: string, path: string, body: string = ''): {
  timestamp: string
  signature: string
} {
  const timestamp = Date.now().toString()
  const payload = `${timestamp}.${method}.${path}.${body}`
  const signature = createHmac('sha256', ARMADA_API_SECRET)
    .update(payload)
    .digest('hex')
  return { timestamp, signature }
}

function armadaHeaders(method: string, path: string, body: string = '') {
  const { timestamp, signature } = sign(method, path, body)
  return {
    'Authorization': `Key ${ARMADA_API_KEY}`,
    'x-armada-timestamp': timestamp,
    'x-armada-signature': signature,
    'Content-Type': 'application/json',
  }
}

async function armadaFetch(path: string, method: string, body: Record<string, unknown>, maxRetries = 2): Promise<{ res: Response; json: Record<string, unknown> } | null> {
  const bodyStr = JSON.stringify(body)
  for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
    try {
      const res = await fetch(`${ARMADA_BASE}${path}`, {
        method,
        headers: armadaHeaders(method, path, bodyStr),
        body: bodyStr,
        signal: AbortSignal.timeout(15000),
      })
      const json = await res.json() as Record<string, unknown>
      return { res, json }
    } catch (err) {
      console.error(`Armada API attempt ${attempt}/${maxRetries + 1} failed:`, err)
      if (attempt <= maxRetries) await new Promise((r) => setTimeout(r, 1000 * attempt))
    }
  }
  return null
}

export interface CreateDeliveryParams {
  orderId: number
  branchKey: BranchKey
  customerName: string
  customerPhone: string
  amount: number
  address: {
    area?: string
    block?: string
    street?: string
    building?: string
    latitude?: number
    longitude?: number
  }
}

export interface ArmadaDelivery {
  id: string
  reference: string
  status: string
  trackingLink: string
  deliveryFee: number
  code: string
}

export async function createDelivery(params: CreateDeliveryParams): Promise<ArmadaDelivery | null> {
  if (!ARMADA_API_KEY || !ARMADA_API_SECRET) {
    console.warn('Armada not configured — skipping delivery dispatch')
    return null
  }

  const branchId = BRANCHES[params.branchKey]
  if (!branchId) {
    console.error('Invalid branch key:', params.branchKey)
    return null
  }

  const hasKuwaitAddress = params.address.area && params.address.block && params.address.street

  const destination = hasKuwaitAddress
    ? {
        contact_name: params.customerName,
        contact_phone: params.customerPhone,
        area: params.address.area,
        block: params.address.block,
        street: params.address.street,
        building: params.address.building || 'N/A',
      }
    : {
        contact_name: params.customerName,
        contact_phone: params.customerPhone,
        latitude: params.address.latitude || 29.3759,
        longitude: params.address.longitude || 47.9774,
        first_line: [params.address.area, params.address.street].filter(Boolean).join(', '),
      }

  const bodyObj = {
    reference: `ALB-${params.orderId}`,
    payment: {
      amount: params.amount,
      type: 'paid',
    },
    origin_format: 'branch_format',
    origin: { branch_id: branchId },
    destination_format: hasKuwaitAddress ? 'kuwait_format' : 'location_format',
    destination,
  }

  const result = await armadaFetch('/v2/deliveries', 'POST', bodyObj)
  if (!result) return null
  const { res, json } = result

  if (!res.ok) {
    console.error('Armada delivery creation failed:', res.status, json)
    return null
  }

    if (!json.code) {
      console.error('Armada delivery response missing code:', json)
      return null
    }

    const logistics = json.logistics as Record<string, unknown> | undefined

    return {
      id: json.code as string,
      reference: `ALB-${params.orderId}`,
      status: json.status as string,
      trackingLink: (logistics?.tracking_url as string) || '',
      deliveryFee: (json.delivery_fee as number) || 0,
      code: json.code as string,
    }
}

const estimateCache = new Map<string, { fee: number; expiresAt: number }>()

function getCachedEstimate(key: string): number | null {
  const entry = estimateCache.get(key)
  if (!entry || Date.now() > entry.expiresAt) return null
  return entry.fee
}

function setCachedEstimate(key: string, fee: number): void {
  estimateCache.set(key, { fee, expiresAt: Date.now() + 5 * 60 * 1000 })
  if (estimateCache.size > 1000) {
    const first = estimateCache.keys().next()
    if (!first.done) estimateCache.delete(first.value)
  }
}

export async function estimateFee(params: {
  branchKey?: BranchKey
  address: {
    area?: string
    block?: string
    street?: string
    building?: string
    latitude?: number
    longitude?: number
  }
}): Promise<number | null> {
  if (!ARMADA_API_KEY || !ARMADA_API_SECRET) return null

  const rawBranchKey = (params.branchKey || process.env.ARMADA_DEFAULT_BRANCH || 'qurain').toLowerCase()
  if (!['fahad', 'qurain', 'bneid'].includes(rawBranchKey)) return null
  const branchKey = rawBranchKey as BranchKey
  const branchId = BRANCHES[branchKey]
  if (!branchId) return null

  const cacheKey = `${branchKey}:${JSON.stringify(params.address)}`
  const cached = getCachedEstimate(cacheKey)
  if (cached !== null) return cached

  const CENTER_KUWAIT = { lat: 29.369, lng: 47.985 }

  const AREA_COORDS: Record<string, { lat: number; lng: number }> = {
    salmiya: { lat: 29.339, lng: 48.076 },
    salwa: { lat: 29.296, lng: 48.080 },
    hawally: { lat: 29.330, lng: 48.030 },
    jabriya: { lat: 29.257, lng: 48.000 },
    bayan: { lat: 29.304, lng: 48.040 },
    mishref: { lat: 29.267, lng: 48.060 },
    surra: { lat: 29.283, lng: 48.000 },
    faiha: { lat: 29.314, lng: 48.010 },
    shamiya: { lat: 29.347, lng: 47.960 },
    qadsiya: { lat: 29.300, lng: 47.970 },
    dasma: { lat: 29.317, lng: 47.993 },
    dasman: { lat: 29.369, lng: 47.988 },
    sharq: { lat: 29.375, lng: 47.975 },
    'kuwait city': { lat: 29.369, lng: 47.978 },
    fahaheel: { lat: 29.083, lng: 48.130 },
    mangaf: { lat: 29.100, lng: 48.140 },
    'abu hulifa': { lat: 29.129, lng: 48.118 },
    fintas: { lat: 29.172, lng: 48.118 },
    mahboula: { lat: 29.144, lng: 48.118 },
    egaila: { lat: 29.153, lng: 48.084 },
    ardhiya: { lat: 29.298, lng: 47.945 },
    rai: { lat: 29.315, lng: 47.921 },
    dajeej: { lat: 29.378, lng: 47.958 },
    farwaniya: { lat: 29.283, lng: 47.935 },
    kheitan: { lat: 29.285, lng: 47.927 },
    'abdullah al mubarak': { lat: 29.244, lng: 48.100 },
    'sabah al salem': { lat: 29.257, lng: 48.040 },
    nuzha: { lat: 29.318, lng: 47.983 },
    qurtuba: { lat: 29.263, lng: 47.970 },
    rabia: { lat: 29.278, lng: 47.888 },
    yarmouk: { lat: 29.255, lng: 47.978 },
    khaldiya: { lat: 29.332, lng: 47.955 },
    kaifan: { lat: 29.334, lng: 47.970 },
    mansouriya: { lat: 29.343, lng: 47.979 },
    'bneid al qar': { lat: 29.373, lng: 47.999 },
    qurain: { lat: 29.200, lng: 48.067 },
    'fahad al ahmad': { lat: 29.125, lng: 48.110 },
    khaitan: { lat: 29.285, lng: 47.927 },
    andalus: { lat: 29.233, lng: 47.960 },
    taima: { lat: 29.225, lng: 47.935 },
    rihab: { lat: 29.258, lng: 47.930 },
  }

  const areaName = (params.address.area || '').toLowerCase().trim()
  const coords = AREA_COORDS[areaName] || CENTER_KUWAIT

  // BUG FIX (delivery fee undercharge):
  // This function quotes the fee that gets charged to the customer at
  // checkout, but `createDelivery()` — the function that actually dispatches
  // the real shipment — uses `kuwait_format` with the EXACT area/block/street
  // the customer typed. This function used to *always* use `location_format`
  // with a rough per-area centroid (see AREA_COORDS above), which is only
  // accurate to the middle of an entire district. A block on the far edge of
  // an area is charged as if it were at the area's center, so real Armada
  // dispatch fees for outlying blocks come out higher than the quoted/charged
  // estimate — customers are quoted (and charged) LESS than the real cost.
  //
  // A past commit deliberately switched this to `location_format` because
  // `kuwait_format` was "broken on Armada estimate endpoint" at the time. To
  // respect that finding without reintroducing the undercharge bug, we now
  // try the accurate `kuwait_format` estimate FIRST (matching what dispatch
  // will actually use) whenever we have a full area/block/street, and only
  // fall back to the approximate `location_format` centroid if that call
  // fails. A small safety buffer is added to the approximate fallback so we
  // never systematically undercharge when we're forced to guess.
  const hasKuwaitAddress = !!(params.address.area && params.address.block && params.address.street)

  if (hasKuwaitAddress) {
    const accurateFee = await estimateFeeKuwaitFormat(params.address, branchId)
    if (accurateFee !== null) {
      setCachedEstimate(cacheKey, accurateFee)
      return accurateFee
    }
    console.warn('Armada kuwait_format estimate failed — falling back to approximate location_format estimate for', areaName || '(no area)')
  }

  const destination = {
    contact_name: 'Customer',
    contact_phone: '+96500000000',
    latitude: params.address.latitude || coords.lat,
    longitude: params.address.longitude || coords.lng,
    first_line: [params.address.area, params.address.block, params.address.street].filter(Boolean).join(', '),
  }

  const bodyObj = {
    origin_format: 'branch_format',
    origin: { branch_id: branchId },
    destination_format: 'location_format',
    destination,
  }

  const bodyStr = JSON.stringify(bodyObj)
  const path = '/v2/deliveries/estimate'
  const headers = armadaHeaders('POST', path, bodyStr)

  try {
    const res = await fetch(`${ARMADA_BASE}${path}`, {
      method: 'POST',
      headers,
      body: bodyStr,
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) {
      const errText = await res.text()
      console.error('Armada estimate failed:', res.status, errText)
      return null
    }
    // CONFIRMED ROOT CAUSE (checked against the real Armada OpenAPI spec at
    // https://docs.armadadelivery.com/openapi/v2.yaml): the /v2/deliveries
    // /estimate response schema is `{ fee, currency, distance, duration }` —
    // NOT `{ delivery_fee }` like the `/v2/deliveries` (create) response.
    // This code was reading `delivery_fee`/`deliveryFee`, which the estimate
    // endpoint never returns, so `fee` here was ALWAYS null/undefined
    // regardless of destination_format. That is almost certainly what the
    // previous "kuwait_format broken on estimate endpoint" finding actually
    // was — the parsing was broken, not the format. Whatever fallback price
    // the checkout used when this returned null is what customers were
    // actually charged, which is the real source of the delivery-fee
    // mismatch reported by the client.
    const json = (await res.json()) as { fee?: number }
    let fee = typeof json.fee === 'number' ? json.fee : null
    if (fee !== null) {
      // This estimate is only accurate to the area centroid, not the real
      // block — add a small buffer so we don't quote/charge less than the
      // real per-block dispatch fee will turn out to be.
      const bufferFils = Number(process.env.ARMADA_ESTIMATE_BUFFER_FILS || 250)
      fee = Math.round((fee + bufferFils / 1000) * 1000) / 1000
      setCachedEstimate(cacheKey, fee)
    }
    return fee
  } catch (err) {
    console.error('Armada estimate error:', err)
    return null
  }
}

/**
 * Accurate estimate using the exact area/block/street (`kuwait_format`) —
 * the same destination format used by the real `createDelivery()` dispatch.
 * Returns null on any failure so the caller can fall back to the
 * approximate centroid-based estimate.
 */
async function estimateFeeKuwaitFormat(
  address: { area?: string; block?: string; street?: string; building?: string },
  branchId: string,
): Promise<number | null> {
  const destination = {
    contact_name: 'Customer',
    contact_phone: '+96500000000',
    area: address.area,
    block: address.block,
    street: address.street,
    building: address.building || 'N/A',
  }

  const bodyObj = {
    origin_format: 'branch_format',
    origin: { branch_id: branchId },
    destination_format: 'kuwait_format',
    destination,
  }

  const bodyStr = JSON.stringify(bodyObj)
  const path = '/v2/deliveries/estimate'
  const headers = armadaHeaders('POST', path, bodyStr)

  try {
    const res = await fetch(`${ARMADA_BASE}${path}`, {
      method: 'POST',
      headers,
      body: bodyStr,
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) {
      console.error('Armada kuwait_format estimate failed:', res.status, await res.text())
      return null
    }
    // Per the Estimate schema (fee/currency/distance/duration) — NOT
    // delivery_fee, which only exists on the create-delivery response.
    const json = (await res.json()) as { fee?: number }
    return typeof json.fee === 'number' ? json.fee : null
  } catch (err) {
    console.error('Armada kuwait_format estimate error:', err)
    return null
  }
}

export async function cancelDelivery(deliveryId: string, reason: string): Promise<{ ok: boolean; error?: string }> {
  const path = `/v2/deliveries/${deliveryId}/cancel`
  const bodyStr = JSON.stringify({ reason })
  const headers = armadaHeaders('POST', path, bodyStr)

  try {
    const res = await fetch(`${ARMADA_BASE}${path}`, {
      method: 'POST',
      headers,
      body: bodyStr,
      signal: AbortSignal.timeout(10000),
    })
    if (res.ok) return { ok: true }
    let error: string | undefined
    try { const body = await res.json() as Record<string, unknown>; error = (body.message || body.error) as string | undefined } catch {  }
    console.error(`Armada cancel failed (${res.status}):`, error || res.statusText)
    return { ok: false, error: error || `Armada returned status ${res.status}` }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Armada cancel request failed' }
  }
}

export async function retryDelivery(deliveryId: string): Promise<{ ok: boolean; error?: string }> {
  const path = `/v2/deliveries/${deliveryId}/retry`
  const headers = armadaHeaders('POST', path)

  try {
    const res = await fetch(`${ARMADA_BASE}${path}`, {
      method: 'POST',
      headers,
      signal: AbortSignal.timeout(10000),
    })
    if (res.ok) return { ok: true }
    let error: string | undefined
    try { const body = await res.json() as Record<string, unknown>; error = (body.message || body.error) as string | undefined } catch {  }
    console.error(`Armada retry failed (${res.status}):`, error || res.statusText)
    return { ok: false, error: error || `Armada returned status ${res.status}` }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Armada retry request failed' }
  }
}

export async function getDelivery(deliveryId: string): Promise<Record<string, unknown> | null> {
  const path = `/v2/deliveries/${deliveryId}`
  const headers = armadaHeaders('GET', path)

  try {
    const res = await fetch(`${ARMADA_BASE}${path}`, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(10000),
    })
    if (!res.ok) return null
    return await res.json() as Record<string, unknown>
  } catch {
    return null
  }
}
