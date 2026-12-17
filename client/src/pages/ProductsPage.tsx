import { useEffect, useState, useMemo, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { getProducts, getCategories } from '../lib/api'
import { useLocale } from '../contexts/LocaleContext'
import { useLingui } from '@lingui/react'
import type { Product, Category } from '../lib/types'
import { ProductCard } from '../components/ProductCard'
import { Input } from '../components/Input'
import { Button } from '../components/Button'
import { Seo } from '../components/Seo'
import { PageState } from '../components/PageState'
import { SearchSuggestionsDropdown } from '../components/SearchSuggestions'
import { i18n } from '@lingui/core'

const PAGE_SIZE = 12

// Last product list per API query, kept for the session. Returning to this page
// (browser back from a product) then renders the full list on the first paint,
// so ScrollRestoration can put the shopper back where they were.
const productsCache = new Map<string, Product[]>()

// Builds the /products API query string from the page's filter params.
function productsQuery(searchParams: URLSearchParams, displayCount: number): string {
  const params = new URLSearchParams()
  for (const key of ['q', 'category', 'category_slug', 'sort', 'min_price', 'max_price'] as const) {
    const value = searchParams.get(key)
    if (value) params.set(key, value)
  }
  if (searchParams.get('in_stock') === '1') params.set('in_stock', '1')
  // Keep an extra product so the list knows when to offer Load More.
  params.set('limit', String(Math.ceil((displayCount + 1) / 100) * 100))
  return params.toString()
}

export function ProductsPage() {
  useLingui()
  const { locale } = useLocale()
  const [searchParams, setSearchParams] = useSearchParams()
  const show = Number(searchParams.get('show'))
  const displayCount = Number.isSafeInteger(show) && show >= PAGE_SIZE ? show : PAGE_SIZE
  const apiQuery = productsQuery(searchParams, displayCount)
  const [products, setProducts] = useState<Product[]>(() => productsCache.get(apiQuery) ?? [])
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(() => !productsCache.has(apiQuery))
  const [error, setError] = useState('')
  const [categoryError, setCategoryError] = useState('')
  const q = searchParams.get('q') || ''
  const [draft, setDraft] = useState({ committed: q, value: q })
  const query = draft.committed === q ? draft.value : q
  if (draft.committed !== q) setDraft({ committed: q, value: q })
  const productsSearchRef = useRef<HTMLInputElement>(null)
  const [queryFocused, setQueryFocused] = useState(false)
  const blurTimer = useRef(0)
  const [showFilters, setShowFilters] = useState(false)

  const category = searchParams.get('category') || ''
  const categorySlug = searchParams.get('category_slug') || ''
  const sort = searchParams.get('sort') || ''
  const inStock = searchParams.get('in_stock') || ''
  const minPrice = searchParams.get('min_price') || ''
  const maxPrice = searchParams.get('max_price') || ''

  const matchedCategory = useMemo(() => {
    if (!categorySlug) return null
    return categories.find((c) => c.slug === categorySlug) || null
  }, [categories, categorySlug])

  useEffect(() => {
    const ac = new AbortController()
    getCategories(ac.signal).then(setCategories).catch((e) => {
      if (e?.name === 'AbortError') return
      console.error('Categories fetch failed', e)
      setCategoryError(i18n.t('Failed to load categories'))
    })
    return () => ac.abort()
  }, [])

  useEffect(() => {
    const ac = new AbortController()
    const cached = productsCache.get(apiQuery)
    // Cached lists show immediately and refresh quietly; otherwise show the skeleton.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (cached) setProducts(cached)
    else setLoading(true)
    setError('')
    getProducts(apiQuery, ac.signal).then((r) => {
      if (ac.signal.aborted) return
      const list = r ?? []
      productsCache.set(apiQuery, list)
      setProducts(list)
    }).catch((e) => {
      if (e?.name === 'AbortError') return
      if (!cached) setError(e instanceof Error ? e.message : (i18n.t('Failed to load products')))
    }).finally(() => {
      if (!ac.signal.aborted) setLoading(false)
    })
    return () => ac.abort()
  }, [apiQuery])

  // Changing any filter starts the list over at the first page.
  function updateFilter(key: string, value: string) {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      if (value) next.set(key, value)
      else next.delete(key)
      next.delete('show')
      return next
    })
  }

  function loadMore() {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      next.set('show', String(displayCount + PAGE_SIZE))
      return next
    }, { replace: true, preventScrollReset: true })
  }

  function clearAllFilters() {
    setSearchParams(new URLSearchParams())
    setDraft({ committed: '', value: '' })
  }

  function handleSearch(e: React.FormEvent) {
    e.preventDefault()
    setQueryFocused(false)
    updateFilter('q', query.trim())
  }

  const hasActiveFilters = q || category || categorySlug || sort || inStock || minPrice || maxPrice

  const pageTitle = matchedCategory
    ? (locale === 'ar' ? matchedCategory.name_ar : matchedCategory.name_en)
    : i18n.t('Products')

  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      <Seo title={pageTitle} description={i18n.t('Shop premium perfumes, oud, incense, and musk oils in Kuwait')} />
      <h1 className="text-3xl font-semibold font-display mb-6">{pageTitle}</h1>

      <button
        type="button"
        onClick={() => setShowFilters(!showFilters)}
        className="md:hidden flex items-center gap-2 w-full mb-4 px-4 py-2.5 border border-border rounded-lg bg-bg text-ink text-sm hover:bg-surface transition-colors"
      >
        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <line x1="4" y1="6" x2="20" y2="6"/><line x1="8" y1="12" x2="20" y2="12"/><line x1="12" y1="18" x2="20" y2="18"/>
        </svg>
        <span className="font-medium">{i18n.t('Filters')}</span>
        <svg className={`transition-transform ml-auto ${showFilters ? 'rotate-180' : ''}`} xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="6 9 12 15 18 9"/>
        </svg>
      </button>

      <div className="flex flex-col md:flex-row gap-8">
        <aside className={`${showFilters ? 'block' : 'hidden'} md:block w-full md:w-64 shrink-0 space-y-6`}>
          <form onSubmit={handleSearch}>
            <div className="relative">
              <label htmlFor="products-search">
                <span className="sr-only">{i18n.t('Search...')}</span>
                <Input
                  key={q}
                  ref={productsSearchRef}
                  id="products-search"
                  autoComplete="off"
                  type="text"
                  value={query}
                  onChange={(e) => { setDraft({ committed: q, value: e.target.value }); setQueryFocused(true) }}
                  onFocus={() => { clearTimeout(blurTimer.current); setQueryFocused(true) }}
                  onBlur={() => { blurTimer.current = setTimeout(() => setQueryFocused(false), 200) }}
                  placeholder={i18n.t('Search...')}
                />
              </label>
              {queryFocused && <SearchSuggestionsDropdown query={query} locale={locale} onSelect={() => setQueryFocused(false)} anchorRef={productsSearchRef} />}
            </div>
          </form>

          <div>
            <h3 className="font-semibold mb-2">{i18n.t('Category')}</h3>
            <select
              value={categorySlug || category}
              onChange={(e) => {
                const val = e.target.value
                setSearchParams((prev) => {
                  const next = new URLSearchParams(prev)
                  if (!val) {
                    next.delete('category')
                    next.delete('category_slug')
                  } else if (categories.find((c) => String(c.id) === val)) {
                    next.set('category', val)
                    next.delete('category_slug')
                  } else {
                    next.set('category_slug', val)
                    next.delete('category')
                  }
                  next.delete('show')
                  return next
                })
              }}
              className="w-full border border-border rounded-sm px-[14px] py-[10px] bg-bg text-ink focus:outline-none focus:border-primary"
            >
              <option value="">{i18n.t('All')}</option>
              {(categories ?? []).map((cat) => (
                <option key={cat.id} value={cat.slug}>
                  {locale === 'ar' ? cat.name_ar : cat.name_en}
                </option>
              ))}
            </select>
            {categoryError && <p className="text-xs text-destructive mt-1">{categoryError}</p>}
          </div>

          <div>
            <h3 className="font-semibold mb-2">{i18n.t('Availability')}</h3>
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={inStock === '1'}
                onChange={(e) => updateFilter('in_stock', e.target.checked ? '1' : '')}
                className="accent-primary"
              />
              {i18n.t('In Stock Only')}
            </label>
          </div>

          <div>
            <h3 className="font-semibold mb-2">{i18n.t('Price')}</h3>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min="0"
                placeholder={i18n.t('Min')}
                value={minPrice}
                onChange={(e) => updateFilter('min_price', e.target.value)}
                className="w-full border border-border rounded-sm px-3 py-2 bg-bg text-ink text-base focus:outline-none focus:border-primary"
              />
              <span className="text-ink-dim">—</span>
              <input
                type="number"
                min="0"
                placeholder={i18n.t('Max')}
                value={maxPrice}
                onChange={(e) => updateFilter('max_price', e.target.value)}
                className="w-full border border-border rounded-sm px-3 py-2 bg-bg text-ink text-base focus:outline-none focus:border-primary"
              />
            </div>
          </div>

          <div>
            <h3 className="font-semibold mb-2">{i18n.t('Sort')}</h3>
            <select
              value={sort}
              onChange={(e) => updateFilter('sort', e.target.value)}
              className="w-full border border-border rounded-sm px-[14px] py-[10px] bg-bg text-ink focus:outline-none focus:border-primary"
            >
              <option value="">{i18n.t('Newest')}</option>
              <option value="price_asc">{i18n.t('Price: Low to High')}</option>
              <option value="price_desc">{i18n.t('Price: High to Low')}</option>
            </select>
          </div>

          {hasActiveFilters && (
            <Button type="button" variant="outline" onClick={clearAllFilters} className="w-full">
              {i18n.t('Clear All')}
            </Button>
          )}
        </aside>

        <div className="flex-1">
          {loading ? (
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-6" aria-hidden="true">
              {Array.from({ length: PAGE_SIZE }).map((_, i) => (
                <div key={i} className="bg-surface rounded-md p-3 sm:p-5 border border-border">
                  <div className="aspect-[3/4] rounded mb-2 animate-pulse bg-border/60" />
                  <div className="min-h-[40px] sm:min-h-[44px] mb-1">
                    <div className="h-5 sm:h-[22px] rounded animate-pulse bg-border/60 mb-1" />
                    <div className="h-5 sm:h-[22px] w-2/3 rounded animate-pulse bg-border/60" />
                  </div>
                  <div className="h-5 sm:h-6 w-1/3 rounded animate-pulse bg-border/60" />
                </div>
              ))}
            </div>
          ) : (
            <PageState error={error} empty={products.length === 0} emptyMessage={i18n.t('No products found')}>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-6">
              {(products ?? []).slice(0, displayCount).map((product, index) => (
                <ProductCard key={product.id} product={product} priority={index < 2} heading="h2" />
              ))}
            </div>
            {displayCount < products.length && (
              <div className="text-center mt-8">
                <button
                  type="button"
                  onClick={loadMore}
                  className="px-6 py-2 border border-primary text-primary rounded-md hover:bg-primary-dim/20 transition-colors duration-200"
                >
                  {i18n.t('Load More')}
                </button>
              </div>
            )}
            </PageState>
          )}
        </div>
      </div>
    </div>
  )
}
