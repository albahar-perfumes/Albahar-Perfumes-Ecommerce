import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { withLock } from '../lib/locks'
import { useAuth } from './AuthContext'
import { fetchApi, loginCurrent } from '../lib/api/core'
import { guestWishlist } from '../lib/guestWishlist'

interface Wishlist {
  ids: number[]
  loading: boolean
  error: boolean
  toggle: (id: number) => void
  retry: () => void
}

const WishlistContext = createContext<Wishlist | null>(null)
const empty: number[] = []

// Render G1's product cards in the read-only staff preview without syncing a guest list.
export function PreviewWishlist({ children }: { children: ReactNode }) {
  return <WishlistContext.Provider value={{ ids: empty, loading: true, error: false, toggle() {}, retry() {} }}>
    {children}
  </WishlistContext.Provider>
}

async function syncWishlist(token: string, signal: AbortSignal) {
  const headers = { Authorization: `Bearer ${token}` }
  // Another tab can finish a merge before its storage change reaches this tab.
  let ids = await fetchApi<number[]>('/wishlist', { headers }, signal)
  if (!Array.isArray(ids)) throw new Error('Invalid wishlist response')
  const saved = new Set(ids)
  const guest = guestWishlist.latest()
  const pending = guest.filter(id => !saved.has(id))
  // Oldest batch first. A failed response leaves the full guest list for a safe retry.
  for (let end = pending.length; end > 0; end -= 100) {
    if (signal.aborted || !loginCurrent(token)) return
    const product_ids = pending.slice(Math.max(0, end - 100), end)
    ids = await fetchApi<number[]>('/wishlist/merge', { method: 'POST', headers, body: JSON.stringify({ product_ids }) }, signal)
    if (!Array.isArray(ids)) throw new Error('Invalid wishlist response')
  }
  if (signal.aborted || !loginCurrent(token)) return
  if (guest.length) {
    const merged = new Set(guest)
    guestWishlist.set(guestWishlist.latest().filter(id => !merged.has(id)))
  }
  return ids
}

export function WishlistProvider({ children }: { children: ReactNode }) {
  const { user, token, checkSession } = useAuth()
  const session = user && !user.previewLogin ? token : null
  const guest = useSyncExternalStore(guestWishlist.subscribe, guestWishlist.get)
  const [account, setAccount] = useState<{ session: string; ids: number[]; error: boolean } | null>(null)
  const [refresh, setRefresh] = useState(0)
  const [writing, setWriting] = useState<string | null>(null)
  const write = useRef<AbortController | null>(null)
  const [previousSession, setPreviousSession] = useState(session)
  if (previousSession !== session) { setPreviousSession(session); setAccount(null); setWriting(null) }

  useEffect(() => {
    // Another tab can log in or out before this page hears about it. The shopper and the token must match too.
    if (!session || !checkSession()) return
    const ac = new AbortController()
    const current = () => !ac.signal.aborted && loginCurrent(session)
    const load = async () => {
      const ids = current() ? await syncWishlist(session, ac.signal) : undefined
      if (ids && current()) setAccount({ session, ids, error: false })
      // The page changes to the current login, which loads its own list.
      else if (!ac.signal.aborted) checkSession()
    }
    // Other shop tabs also see sign-in. Only one should submit the guest list.
    withLock('guest-wishlist-merge', { signal: ac.signal }, load).catch(() => {
      if (current()) setAccount({ session, ids: [], error: true })
      else if (!ac.signal.aborted) checkSession()
    })
    return () => { ac.abort(); write.current?.abort(); write.current = null }
  }, [session, refresh, checkSession])

  const active = session && account?.session === session ? account : null
  const retry = () => { setAccount(null); setWriting(null); setRefresh(n => n + 1) }
  function toggle(id: number) {
    if (!session) {
      // The heart shows the intended action, but another tab may have changed the list.
      const latest = guestWishlist.latest()
      if (guest.includes(id)) guestWishlist.set(latest.filter(i => i !== id))
      else guestWishlist.set(latest.includes(id) ? latest : [id, ...latest])
      return
    }
    if (!active || active.error || write.current || !checkSession()) return
    const ac = new AbortController()
    write.current = ac
    setWriting(session)
    fetchApi<number[]>(`/wishlist/${id}`, { method: active.ids.includes(id) ? 'DELETE' : 'PUT',
      headers: { Authorization: `Bearer ${session}` } }, ac.signal).then(ids => {
      if (!ac.signal.aborted && loginCurrent(session)) setAccount({ session, ids, error: false })
    }).catch(() => {
      if (!ac.signal.aborted && loginCurrent(session)) setAccount({ ...active, error: true })
    }).finally(() => {
      // A write stopped by a change of login has no newer write to wait for.
      if (write.current === ac || !write.current) { write.current = null; setWriting(null) }
    })
  }

  return <WishlistContext.Provider value={{ ids: session ? active?.ids ?? empty : guest,
    loading: !!session && (!active || writing === session), error: !!active?.error, retry, toggle }}>
    {children}
  </WishlistContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useWishlist() {
  const value = useContext(WishlistContext)
  if (!value) throw new Error('useWishlist must be used within WishlistProvider')
  return value
}
