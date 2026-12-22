const key = 'recently-viewed'
const limit = 4

export function recentlyViewed(): number[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (!Array.isArray(ids)) return []
    const valid = ids.filter((id): id is number => Number.isSafeInteger(id) && id > 0)
    return [...new Set(valid)].slice(0, limit)
  } catch { return [] }
}

export function recordProductView(id: number) {
  const ids = [...new Set([id, ...recentlyViewed()])].slice(0, limit)
  try { localStorage.setItem(key, JSON.stringify(ids)) } catch { /* History is optional. */ }
}
