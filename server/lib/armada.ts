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

export function isDeliveryCode(code: unknown): code is string {
  return typeof code === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(code) && code !== 'reserving'
}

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

export interface CreateDeliveryParams {
  orderId: number
  branchKey: BranchKey
  customerName: string
  customerPhone: string
  amount: number
  paymentType: 'paid' | 'cash'
  reference: string
  address: {
    area?: string
    block?: string
    street?: string
    building?: string
    floor?: string
    apartment?: string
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

async function armadaError(res: Response) {
  const text = await res.text()
  let reason: unknown = text
  try {
    const data = JSON.parse(text)
    reason = typeof data === 'string' ? data : data?.message || data?.error
  } catch { /* Armada also returns plain text. */ }
  return typeof reason === 'string' && reason.trim() ? reason.slice(0, 500) : `Armada returned ${res.status}`
}

// On an ambiguous response keep the claim: Armada can book a second driver for the same reference.
export async function createDelivery(params: CreateDeliveryParams): Promise<ArmadaDelivery | { error: string } | 'unknown'> {
  if (!ARMADA_API_KEY || !ARMADA_API_SECRET) {
    console.warn('Armada not configured — skipping delivery dispatch')
    return { error: 'Armada is not configured' }
  }

  const branchId = BRANCHES[params.branchKey]
  if (!branchId) {
    console.error('Invalid branch key:', params.branchKey)
    return { error: 'Pickup branch is not configured' }
  }

  // A map pin can qualify a cash order even when the district name isn't in
  // our catalogue. Send that same location rather than geocoding the name.
  const cashLocation = params.paymentType === 'cash' && params.address.latitude != null && params.address.longitude != null
  const hasKuwaitAddress = !cashLocation && params.address.area && params.address.block && params.address.street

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
        first_line: [params.address.area, params.address.block, params.address.street, params.address.building].filter(Boolean).join(', '),
      }

  const bodyObj: Record<string, unknown> = {
    reference: params.reference,
    payment: {
      amount: params.amount,
      type: params.paymentType,
    },
    origin_format: 'branch_format',
    origin: { branch_id: branchId },
    destination_format: hasKuwaitAddress ? 'kuwait_format' : 'location_format',
    destination: {
      ...destination,
      floor: params.address.floor || undefined,
      apartment: params.address.apartment || undefined,
    },
  }

  const path = '/v2/deliveries'
  const body = JSON.stringify(bodyObj)
  try {
    const res = await fetch(`${ARMADA_BASE}${path}`, {
      method: 'POST', headers: armadaHeaders('POST', path, body), body,
      signal: AbortSignal.timeout(15000), redirect: 'error',
    })
    if (!res.ok) {
      console.error(`Armada booking ALB-${params.orderId} returned ${res.status}`)
      if (res.status >= 500 || [408, 409].includes(res.status)) return 'unknown'
      return { error: await armadaError(res) }
    }
    const json = await res.json() as Record<string, unknown>
    if (!isDeliveryCode(json.code) || (json.reference && json.reference !== params.reference)) return 'unknown'
    const logistics = json.logistics as Record<string, unknown> | undefined

    return {
      id: json.code,
      reference: params.reference,
      status: typeof json.status === 'string' ? json.status : 'pending',
      trackingLink: typeof logistics?.tracking_url === 'string' && /^https:\/\//i.test(logistics.tracking_url) ? logistics.tracking_url : '',
      deliveryFee: typeof json.delivery_fee === 'number' ? json.delivery_fee : 0,
      code: json.code,
    }
  } catch (err) {
    console.error(`Armada booking ALB-${params.orderId} could not be confirmed`, err)
    return 'unknown'
  }
}

// A null fee is a failed estimate. The order right after it uses the fallback fee that
// the shopper saw, instead of waiting for Armada again.
const estimateCache = new Map<string, { fee: number | null; expiresAt: number }>()

/** Estimates that Armada has not answered yet. Equal requests share one answer, so they never show different fees. */
const pendingEstimates = new Map<string, Promise<number | null>>()

function getCachedEstimate(key: string): number | null | undefined {
  const entry = estimateCache.get(key)
  if (!entry || Date.now() > entry.expiresAt) return undefined
  return entry.fee
}

function setCachedEstimate(key: string, fee: number | null): void {
  estimateCache.set(key, { fee, expiresAt: Date.now() + (fee === null ? 30 : 5 * 60) * 1000 })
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

  const hasRealCoords = typeof params.address.latitude === 'number' && typeof params.address.longitude === 'number'

  const destination = {
    contact_name: 'Customer',
    contact_phone: '+96500000000',
    latitude: hasRealCoords ? params.address.latitude : coords.lat,
    longitude: hasRealCoords ? params.address.longitude : coords.lng,
    first_line: [params.address.area, params.address.block, params.address.street].filter(Boolean).join(', ') || 'Kuwait',
  }

  const bodyObj = {
    origin_format: 'branch_format',
    origin: { branch_id: branchId },
    destination_format: 'location_format',
    destination,
  }

  const bodyStr = JSON.stringify(bodyObj)
  // Equal requests share an answer. Only a fee for approximate coordinates gets the safety buffer.
  const cacheKey = `${hasRealCoords}:${bodyStr}`
  const cached = getCachedEstimate(cacheKey)
  if (cached !== undefined) return cached

  let pending = pendingEstimates.get(cacheKey)
  if (!pending) {
    pending = requestEstimate(bodyStr, hasRealCoords).then(fee => {
      setCachedEstimate(cacheKey, fee)
      return fee
    }).finally(() => pendingEstimates.delete(cacheKey))
    pendingEstimates.set(cacheKey, pending)
  }
  return pending
}

async function requestEstimate(bodyStr: string, hasRealCoords: boolean): Promise<number | null> {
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
    const json = (await res.json()) as { delivery_fee?: number; deliveryFee?: number }
    let fee = typeof json.delivery_fee === 'number' ? json.delivery_fee : typeof json.deliveryFee === 'number' ? json.deliveryFee : null
    if (fee !== null && !hasRealCoords) {
      const bufferFils = Number(process.env.ARMADA_ESTIMATE_BUFFER_FILS || 250)
      fee = Math.round((fee + bufferFils / 1000) * 1000) / 1000
    }
    return fee
  } catch (err) {
    console.error('Armada estimate error:', err)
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
      redirect: 'error',
    })
    if (res.ok) {
      const delivery = await res.json() as { status?: string; code?: string; id?: string }
      const matches = delivery.code === deliveryId || (!delivery.code && delivery.id === deliveryId)
      return matches && delivery.status === 'canceled' ? { ok: true } : { ok: false, error: 'Armada did not confirm cancellation' }
    }
    return { ok: false, error: await armadaError(res) }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Armada cancel request failed' }
  }
}

async function signedRead(path: string): Promise<Record<string, unknown> | null> {
  if (!ARMADA_API_KEY || !ARMADA_API_SECRET) return null
  const headers = armadaHeaders('GET', path)

  try {
    const res = await fetch(`${ARMADA_BASE}${path}`, {
      method: 'GET',
      redirect: 'error',
      headers,
      signal: AbortSignal.timeout(10000),
    })
    if (!res.ok) return null
    const data = await res.json()
    return data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : null
  } catch {
    return null
  }
}

export function getDelivery(deliveryId: string) {
  if (!isDeliveryCode(deliveryId)) return Promise.resolve(null)
  return signedRead(`/v2/deliveries/${deliveryId}`)
}

export async function getWallet() {
  const wallet = await signedRead('/v2/wallet')
  if (!wallet) return null
  const { balance, warning_balance_level: threshold, currency } = wallet
  if (typeof balance !== 'number' || !Number.isFinite(balance) ||
      (threshold !== null && (typeof threshold !== 'number' || !Number.isFinite(threshold))) ||
      typeof currency !== 'string' || !currency) return null
  return { balance, threshold, currency }
}
