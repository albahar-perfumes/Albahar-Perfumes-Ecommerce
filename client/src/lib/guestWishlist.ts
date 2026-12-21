const key = 'wishlist'
const listeners = new Set<() => void>()

function read(fallback: number[] = []): number[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (Array.isArray(ids)) return [...new Set(ids.filter((id): id is number => Number.isSafeInteger(id) && id > 0))]
  } catch { return fallback }
  return []
}

let ids = read()
let memoryOnly = false
export const guestWishlist = {
  get: () => ids,
  // A tab can acquire the merge lock before its storage event is delivered.
  latest: () => memoryOnly ? ids : read(ids),
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  },
  set(next: number[]) {
    ids = next
    try { localStorage.setItem(key, JSON.stringify(ids)); memoryOnly = false } catch { memoryOnly = true }
    listeners.forEach(listener => listener())
  },
}

if (typeof window !== 'undefined') window.addEventListener('storage', event => {
  if (event.key !== null && event.key !== key) return
  ids = read()
  listeners.forEach(listener => listener())
})
