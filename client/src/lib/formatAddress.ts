interface AddressLike {
  street?: string | null
  city?: string | null
  area?: string | null
  block?: string | null
  building?: string | null
}

export function formatAddress(a: AddressLike, blkLabel = 'Blk', bldgLabel = 'Bldg'): string {
  const parts: string[] = []
  if (a.street) parts.push(a.street)
  if (a.city) parts.push(a.city)
  if (a.area) parts.push(a.area)
  if (a.block) parts.push(`${blkLabel} ${a.block}`)
  if (a.building) parts.push(`${bldgLabel} ${a.building}`)
  return parts.join(', ')
}
