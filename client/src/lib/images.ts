export function getProductImages(images: string | null): string[] {
  if (!images) return []
  try {
    const parsed = JSON.parse(images) as string[]
    return parsed.map((f) => `/imgs/${f}`)
  } catch {
    console.warn('Failed to parse product images JSON', images)
    return []
  }
}

export function getFirstImage(images: string | null): string | null {
  const all = getProductImages(images)
  return all.length > 0 ? all[0] : null
}
