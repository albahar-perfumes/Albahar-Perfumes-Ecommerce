import { useEffect, useState } from 'react'
import { useLingui } from '@lingui/react'
import { recentlyViewed } from '../../lib/recentlyViewed'
import type { ApiResponse, Product } from '../../lib/types'
import { ProductCard } from '../ProductCard'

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

// On Back the last product moves to the front, outside the restored viewport on phones.
function revealRestoredLink(section: HTMLElement | null) {
  section?.querySelector('a:focus')?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
}

export function RecentlyViewed() {
  const { i18n } = useLingui()
  const [products, setProducts] = useState<Product[]>([])
  useEffect(() => {
    const ids = recentlyViewed()
    if (!ids.length) return
    const ac = new AbortController()
    loadProducts(ids, ac.signal).then(rows => {
      if (!ac.signal.aborted) setProducts(rows)
    }).catch(() => { /* A missing row should not interrupt saved products. */ })
    return () => ac.abort()
  }, [])

  if (!products.length) return null
  return <section ref={revealRestoredLink} className="g1-related" aria-labelledby="recently-viewed">
    <h2 id="recently-viewed">{i18n.t('Recently viewed')}</h2>
    <div className="g1-product-grid">{products.map(product => <ProductCard key={product.id} product={product} focusPrefix="recent:" />)}</div>
  </section>
}
