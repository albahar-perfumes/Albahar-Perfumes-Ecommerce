import { i18n } from '@lingui/core'
import { countryAbroad, countryName } from './abroad'

interface AddressLike {
  street?: string | null
  city?: string | null
  area?: string | null
  block?: string | null
  building?: string | null
  floor?: string | null
  apartment?: string | null
  country?: string | null
  recipient?: string | null
  region?: string | null
  postal_code?: string | null
}

export function formatAddress(a: AddressLike, blkLabel = 'Blk', bldgLabel = 'Bldg'): string {
  const country = countryAbroad(a)
  if (country) return [a.recipient, a.street, a.city, a.region, a.postal_code, countryName(country)].filter(Boolean).join(', ')
  const parts: string[] = []
  if (a.street) parts.push(a.street)
  if (a.city) parts.push(a.city)
  if (a.area) parts.push(a.area)
  if (a.block) parts.push(`${blkLabel} ${a.block}`)
  if (a.building) parts.push(`${bldgLabel} ${a.building}`)
  if (a.floor) parts.push(`${i18n.t('Floor')} ${a.floor}`)
  if (a.apartment) parts.push(`${i18n.t('Apartment')} ${a.apartment}`)
  return parts.join(', ')
}
