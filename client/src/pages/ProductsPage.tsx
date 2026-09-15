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
import { useSuggestions, SearchSuggestionsDropdown } from '../components/SearchSuggestions'
import { i18n } from '@lingui/core'

export function ProductsPage() {
  useLingui()
  const { locale } = useLocale()
  const [searchParams, setSearchParams] = useSearchParams()
  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [categoryError, setCategoryError] = useState('')
  const [query, setQuery] = useState(searchParams.get('q') || '')
  const { suggestions, loading: suggestLoading, clear: clearSuggestions } = useSuggestions(query)
  const productsSearchRef = useRef<HTMLInputElement>(null)
  const [queryFocused, setQueryFocused] = useState(false)
  const blurTimer = useRef(0)
  const [showFilters, setShowFilters] = useState(false)
  const [displayCount, setDisplayCount] = useState(12)
  const PAGE_SIZE = 12

  const q = searchParams.get('q') || ''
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
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true)
    setError('')
    setDisplayCount(PAGE_SIZE)
    const params: Record<string, string> = {}
    if (q) params.q = q
    if (category) params.category = category
    if (categorySlug) params.category_slug = categorySlug
    if (sort) params.sort = sort
    if (inStock === '1') params.in_stock = '1'
    if (minPrice) params.min_price = minPrice
    if (maxPrice) params.max_price = maxPrice
    params.limit = '200'
    getProducts(params, ac.signal).then((r) => setProducts(r ?? [])).catch((e) => {
      if (e?.name === 'AbortError') return
      setError(e instanceof Error ? e.message : (i18n.t('Failed to load products')))
    }).finally(() => setLoading(false))
    return () => ac.abort()
  }, [q, category, categorySlug, sort, inStock, minPrice, maxPrice])

  function updateFilter(key: string, value: string) {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      if (value) next.set(key, value)
      else next.delete(key)
      return next
    })
  }

  function clearAllFilters() {
    setSearchParams(new URLSearchParams())
    setQuery('')
  }

  function handleSearch(e: React.FormEvent) {
    e.preventDefault()
    updateFilter('q', query)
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
                  ref={productsSearchRef}
                  id="products-search"
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onFocus={() => { clearTimeout(blurTimer.current); setQueryFocused(true) }}
                  onBlur={() => { blurTimer.current = setTimeout(() => setQueryFocused(false), 200) }}
                  placeholder={i18n.t('Search...')}
                />
              </label>
              <SearchSuggestionsDropdown suggestions={suggestions} loading={suggestLoading} visible={queryFocused && query.length >= 2} locale={locale} onSelect={() => { clearSuggestions(); setQueryFocused(false); updateFilter('q', query) }} anchorRef={productsSearchRef} />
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
              {(products ?? []).slice(0, displayCount).map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
            {displayCount < products.length && (
              <div className="text-center mt-8">
                <button
                  type="button"
                  onClick={() => setDisplayCount((prev) => prev + PAGE_SIZE)}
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
