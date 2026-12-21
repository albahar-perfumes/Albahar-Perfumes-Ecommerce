import type { Product } from './types'

function millilitres(label: string | null) {
  const normalized = label?.trim().replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 15)).replace('٫', '.')
  const ml = Number(normalized?.match(/^(\d+(?:\.\d+)?)\s*(?:ml|مل)$/i)?.[1])
  return Number.isFinite(ml) && ml > 0 ? ml : undefined
}

export function oilVolume(product: Product) {
  if (!product.has_variants) return millilitres(product.volume)
  const size = product.single_variant
  if (size) return millilitres(size.name_en) ?? millilitres(size.name_ar)
}
