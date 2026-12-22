import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { recentlyViewed } from '../../lib/recentlyViewed'
import { cancelShopFocus } from '../../lib/shopNavigation'
import type { ApiResponse, Product } from '../../lib/types'
import { ProductCard } from '../ProductCard'

const focusPrefix = 'recent:'
const scrollKeys = new Set([' ', 'PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown'])

async function loadProducts(ids: number[], signal: AbortSignal) {
  // The shared API client attaches the account token. Keep this public lookup anonymous and unordered.
  const query = new URLSearchParams({ ids: [...ids].sort((a, b) => a - b).join(',') })
  const response = await fetch(`${import.meta.env.VITE_API_BASE || '/api'}/products?${query}`, {
    signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
  })
  if (!response.ok) return []
  const { data }: ApiResponse<Product[]> = await response.json()
  if (!Array.isArray(data)) return []
  return ids.flatMap(id => data.find(p => p.id === id) ?? [])
}

export function RecentlyViewed({ savedCount }: { savedCount?: number }) {
  const { i18n } = useLingui()
  const { key } = useLocation()
  const section = useRef<HTMLElement>(null)
  const [ids] = useState(recentlyViewed)
  const [products, setProducts] = useState<Product[]>()
  const scrolledAway = useRef(false)
  useEffect(() => {
    if (!ids.length) return
    const ac = new AbortController()
    loadProducts(ids, ac.signal).catch(() => []).then(rows => {
      if (!ac.signal.aborted) setProducts(rows)
    })
    return () => ac.abort()
  }, [ids])

  // A shopper may already be typing or scrolling by the time the cards arrive.
  useLayoutEffect(() => {
    if (!ids.length || (products && savedCount !== undefined)) return
    const ac = new AbortController()
    const cancel = (event: Event) => {
      if (event instanceof KeyboardEvent && (event.defaultPrevented || !scrollKeys.has(event.key) ||
        (event.key === ' ' && event.target instanceof HTMLButtonElement))) return
      if (!products) cancelShopFocus(key, focusPrefix)
      else scrolledAway.current = event.type !== 'focusin' && event.type !== 'click'
    }
    for (const event of ['focusin', 'keydown', 'pointerdown', 'wheel', 'touchmove', 'click']) {
      window.addEventListener(event, cancel, { signal: ac.signal, passive: true })
    }
    return () => ac.abort()
  }, [key, ids, products, savedCount])

  // Reordering on Back or replacing the saved grid can move the focused card offscreen.
  useLayoutEffect(() => {
    if (scrolledAway.current) {
      scrolledAway.current = false
      return
    }
    const control = section.current?.querySelector(':focus')
    if (!control) return
    const { top, bottom } = control.getBoundingClientRect()
    if (top < 0 || bottom > window.innerHeight) control.scrollIntoView({ block: 'center', behavior: 'instant' })
  }, [products, savedCount])

  if (!products?.length) return null
  return <section ref={section} className="g1-related" aria-labelledby="recently-viewed">
    <h2 id="recently-viewed">{i18n.t('Recently viewed')}</h2>
    <div className="g1-product-grid">{products.map(product => <ProductCard key={product.id} product={product} focusPrefix={focusPrefix} />)}</div>
  </section>
}
