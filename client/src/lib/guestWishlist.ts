const key = 'wishlist'
const listeners = new Set<() => void>()

function read(): number[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (Array.isArray(ids)) return [...new Set(ids.filter((id): id is number => Number.isSafeInteger(id) && id > 0))]
  } catch { /* Keep the list usable without persistent storage. */ }
  return []
}

let ids = read()
export const guestWishlist = {
  get: () => ids,
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  },
  set(next: number[]) {
    ids = next
    try { localStorage.setItem(key, JSON.stringify(ids)) } catch { /* The list persists in this tab. */ }
    listeners.forEach(listener => listener())
  },
}

if (typeof window !== 'undefined') window.addEventListener('storage', event => {
  if (event.key !== null && event.key !== key) return
  ids = read()
  listeners.forEach(listener => listener())
})
