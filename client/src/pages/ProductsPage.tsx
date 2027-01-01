import { useEffect, useState, useRef } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { getProducts, getCategories } from '../lib/api'
import { useLocale } from '../contexts/LocaleContext'
import { useWishlist } from '../contexts/WishlistContext'
import type { Product, Category } from '../lib/types'
import { ProductCard } from '../components/ProductCard'
import { Seo } from '../components/Seo'
import { PageState } from '../components/PageState'
import { SearchSuggestionsDropdown } from '../components/SearchSuggestions'
import { ShopIcon } from '../components/shop/ShopIcon'
import { RecentlyViewed } from '../components/shop/RecentlyViewed'
import { Breadcrumbs } from '../components/shop/Breadcrumbs'

const PAGE_SIZE = 12
type Result = Product & { variant_id?: number | null; variant_name_ar?: string | null; variant_name_en?: string | null }
// A cached first paint lets ScrollRestoration return to the exact catalogue row.
const productsCache = new Map<string, Result[]>()

function productsQuery(searchParams: URLSearchParams, displayCount: number) {
  const params = new URLSearchParams()
  for (const key of ['q', 'category', 'category_slug', 'sku', 'sort', 'min_price', 'max_price']) {
    const value = searchParams.get(key)
    if (value) params.set(key, value)
  }
  if (searchParams.get('in_stock') === '1') params.set('in_stock', '1')
  params.set('limit', String(Math.ceil((displayCount + 1) / 100) * 100))
  return params.toString()
}

async function savedProducts(query: string, ids: number[], signal: AbortSignal) {
  const params = new URLSearchParams(query)
  params.set('limit', '100')
  const list: Result[] = []
  for (let i = 0; i < ids.length; i += 100) {
    params.set('ids', ids.slice(i, i + 100).join(','))
    list.push(...await getProducts(params.toString(), signal))
  }
  const order = new Map(ids.map((id, index) => [id, index]))
  const sort = params.get('sort')
  return list.filter(p => order.has(p.id)).sort((a, b) => {
    if (sort && a.price !== b.price) return sort === 'price_desc' ? b.price - a.price : a.price - b.price
    return order.get(a.id)! - order.get(b.id)!
  })
}

export function ProductsPage() {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const [params, setParams] = useSearchParams()
  const wishlist = useWishlist()
  const saved = params.get('saved') === '1'
  const ids = saved ? wishlist.ids : null
  const show = Number(params.get('show'))
  const displayCount = Number.isSafeInteger(show) && show >= PAGE_SIZE ? show : PAGE_SIZE
  const apiQuery = productsQuery(params, displayCount)
  const cacheKey = ids ? `saved=${ids.join(',')}&${apiQuery}` : apiQuery
  const [result, setResult] = useState<{ key: string; list: Result[]; failed?: boolean }>()
  const departments = useOutletContext<Category[] | undefined>()
  const [categories = departments ?? [], setCategories] = useState<Category[]>()
  const [categoryError, setCategoryError] = useState(false)
  const q = params.get('q') || ''
  const [draft, setDraft] = useState({ committed: q, value: q })
  if (draft.committed !== q) setDraft({ committed: q, value: q })
  const searchRef = useRef<HTMLInputElement>(null)
  const [focused, setFocused] = useState(false)
  const blurTimer = useRef(0)
  const [filters, setFilters] = useState(false)
  const category = params.get('category') || ''
  const categorySlug = params.get('category_slug') || ''
  const sort = params.get('sort') || ''
  const inStock = params.get('in_stock') === '1'
  const minPrice = params.get('min_price') || ''
  const maxPrice = params.get('max_price') || ''
  const selected = categories.find(c => categorySlug ? c.slug === categorySlug : String(c.id) === category)
  const filtered = !!(q || category || categorySlug || sort || inStock || minPrice || maxPrice || params.has('sku'))
  const title = saved ? i18n.t('Saved products') : selected ? (locale === 'ar' ? selected.name_ar : selected.name_en) : i18n.t('Products')
  const currentCrumb = saved || q ? { name: saved ? title : i18n.t('Search results'), to: `/products?${params}` } : undefined

  useEffect(() => {
    const ac = new AbortController()
    getCategories(ac.signal).then(setCategories).catch(() => { if (!ac.signal.aborted) setCategoryError(true) })
    return () => { ac.abort(); clearTimeout(blurTimer.current) }
  }, [])

  useEffect(() => {
    const ac = new AbortController()
    const request = ids ? savedProducts(apiQuery, ids, ac.signal) : getProducts(apiQuery, ac.signal)
    request.then(list => {
      if (ac.signal.aborted) return
      if (productsCache.size >= 30) productsCache.delete(productsCache.keys().next().value!)
      productsCache.set(cacheKey, list)
      setResult({ key: cacheKey, list })
    }).catch(() => {
      if (!ac.signal.aborted) setResult({ key: cacheKey, list: [], failed: true })
    })
    return () => ac.abort()
  }, [apiQuery, cacheKey, ids])

  function updateFilter(key: string, value: string) {
    const next = new URLSearchParams(params)
    if (key === 'category_slug') next.delete('category')
    if (value) next.set(key, value)
    else next.delete(key)
    next.delete('show')
    setParams(next, { preventScrollReset: true })
  }

  const current = result?.key === cacheKey ? result : null
  const list = current?.list ?? productsCache.get(cacheKey)
  const loading = !list || (saved && wishlist.loading && !ids?.length)
  const emptySaved = saved && !filtered
  return <div className="g1-shop">
    <Seo title={title} description={i18n.t('Shop premium perfumes, oud, incense, and musk oils in Kuwait')} />
    <div className="g1-collection" data-category={categorySlug || category || undefined}>
      <Breadcrumbs categories={categories} category={selected} current={currentCrumb} />
      <div className="g1-collection-head">
        <h1 className="g1-shop-title">{title}</h1>
        <div className="g1-browse">
          <select aria-label={i18n.t('Category')} value={selected?.slug ?? categorySlug} onChange={e => updateFilter('category_slug', e.target.value)}>
            <option value="">{i18n.t('All categories')}</option>
            {categories.map(c => <option key={c.id} value={c.slug}>{locale === 'ar' ? c.name_ar : c.name_en}</option>)}
          </select>
          {saved ? <Link className="g1-text-link" to="/products">{i18n.t('View All')} <ShopIcon name="arrow" /></Link>
            : <Link className="g1-text-link" to="/products?saved=1"><ShopIcon name="heart" filled={wishlist.ids.length > 0} />{i18n.t('Saved products')}</Link>}
        </div>
      </div>
      {categoryError && <p role="alert">{i18n.t('Failed to load categories')}</p>}
      <div className="g1-browse g1-tools">
        <form role="search" onSubmit={event => { event.preventDefault(); setFocused(false); updateFilter('q', draft.value.trim()) }}
          onBlur={event => {
            if (event.currentTarget.contains(event.relatedTarget)) return
            if (event.relatedTarget) setFocused(false)
            else blurTimer.current = setTimeout(() => setFocused(false), 200)
          }}>
          <button type="submit" aria-label={i18n.t('Search products...')}><ShopIcon name="search" /></button>
          <input ref={searchRef} id="products-search" role="combobox" aria-autocomplete="list" aria-expanded={false} dir="auto" type="text" autoComplete="off" maxLength={120}
            value={draft.value} placeholder={i18n.t('Name, note or size')} aria-label={i18n.t('Search...')}
            onChange={e => { setDraft({ committed: q, value: e.target.value }); setFocused(true) }}
            onFocus={() => { clearTimeout(blurTimer.current); setFocused(true) }} />
          {focused && <SearchSuggestionsDropdown query={draft.value} locale={locale} onSelect={() => setFocused(false)} anchorRef={searchRef} />}
        </form>
        <button type="button" className="g1-text-link" onClick={() => setFilters(!filters)} aria-expanded={filters} aria-controls="shop-filters">
          {i18n.t('Filters')} <ShopIcon name={filters ? 'minus' : 'plus'} />
        </button>
        {filtered && <button type="button" className="g1-text-link" onClick={() => {
          setParams(saved ? { saved: '1' } : {})
          setDraft({ committed: '', value: '' })
        }}>{i18n.t('Clear All')}</button>}
      </div>
      <div id="shop-filters" hidden={!filters} className="g1-filters">
        <label><input type="checkbox" checked={inStock} onChange={e => updateFilter('in_stock', e.target.checked ? '1' : '')} /> {i18n.t('In Stock Only')}</label>
        <label>{i18n.t('Min')}<input type="number" min="0" step="0.001" value={minPrice} onChange={e => updateFilter('min_price', e.target.value)} /></label>
        <label>{i18n.t('Max')}<input type="number" min="0" step="0.001" value={maxPrice} onChange={e => updateFilter('max_price', e.target.value)} /></label>
        <label>{i18n.t('Sort')}<select value={sort} onChange={e => updateFilter('sort', e.target.value)}>
          {q && !saved && <option value="">{i18n.t('Best match')}</option>}
          <option value={q && !saved ? 'newest' : ''}>{i18n.t('Newest')}</option>
          <option value="price_asc">{i18n.t('Price: Low to High')}</option>
          <option value="price_desc">{i18n.t('Price: High to Low')}</option>
        </select></label>
      </div>
      {wishlist.error && <p role="alert">{i18n.t('Could not sync saved products.')} <button type="button" className="g1-text-link" onClick={wishlist.retry}>{i18n.t('Retry')}</button></p>}
      {loading ? <div className="g1-product-grid" role="status" aria-label={i18n.t('Loading...')}>
        {Array.from({ length: PAGE_SIZE }, (_, i) => <div key={i} className="g1-piece-skeleton" aria-hidden="true" />)}
      </div> : !(saved && wishlist.error && !list.length) && <PageState error={current?.failed ? i18n.t('Failed to load products') : null}
        empty={!list.length} emptyMessage={emptySaved ? i18n.t('Select the heart on a fragrance to save it here.') : i18n.t('No products found')}>
        <div className="g1-product-grid">
          {list.slice(0, displayCount).map((product, index) => <ProductCard key={product.id} product={product} heading="h2"
            priority={index < 2} variantId={product.variant_id} size={locale === 'ar' ? product.variant_name_ar : product.variant_name_en} />)}
        </div>
        {displayCount < list.length && <div className="text-center mt-8">
          <button type="button" className="g1-text-link" onClick={() => {
            const next = new URLSearchParams(params)
            next.set('show', String(displayCount + PAGE_SIZE))
            setParams(next, { replace: true, preventScrollReset: true })
          }}>{i18n.t('Load More')}</button>
        </div>}
      </PageState>}
      {saved && <RecentlyViewed savedCount={loading ? undefined : Math.min(list.length, displayCount)} />}
    </div>
  </div>
}
