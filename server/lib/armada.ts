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

  const bodyStr = JSON.stringify(bodyObj)
  const path = '/v2/deliveries'
  const headers = armadaHeaders('POST', path, bodyStr)

  try {
    const res = await fetch(`${ARMADA_BASE}${path}`, {
      method: 'POST',
      headers,
      body: bodyStr,
      signal: AbortSignal.timeout(15000),
    })

    const json = await res.json() as Record<string, unknown>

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
  } catch (err) {
    console.error('Armada API call failed:', err)
    return null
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

  const hasKuwaitAddress = params.address.area && params.address.block && params.address.street
  const destination = hasKuwaitAddress
    ? {
        contact_name: 'Customer',
        contact_phone: '+96500000000',
        area: params.address.area,
        block: params.address.block,
        street: params.address.street,
        building: params.address.building || 'N/A',
      }
    : {
        contact_name: 'Customer',
        contact_phone: '+96500000000',
        latitude: params.address.latitude || 29.3759,
        longitude: params.address.longitude || 47.9774,
        first_line: [params.address.area, params.address.street].filter(Boolean).join(', '),
      }

  const bodyObj = {
    origin_format: 'branch_format',
    origin: { branch_id: branchId },
    destination_format: hasKuwaitAddress ? 'kuwait_format' : 'location_format',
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
    const json = (await res.json()) as { deliveryFee?: number }
    const fee = typeof json.deliveryFee === 'number' ? json.deliveryFee : null
    if (fee !== null) setCachedEstimate(cacheKey, fee)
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
