export function getProductImages(images: string | null): string[] {
  if (!images) return []
  try {
    const parsed = JSON.parse(images)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((f): f is string => typeof f === 'string').map((f) => `/imgs/${f}`)
  } catch {
    console.warn('Failed to parse product images JSON', images)
    return []
  }
}

export function getFirstImage(images: string | null): string | null {
  const all = getProductImages(images)
  return all.length > 0 ? all[0] : null
}
