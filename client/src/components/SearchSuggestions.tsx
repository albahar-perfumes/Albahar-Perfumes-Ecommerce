import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLingui } from '@lingui/react'
import { fetchApi } from '../lib/api/core'
import type { Product } from '../lib/types'
import { Price } from './Price'
import { StoreLink } from './StoreLink'
import { Badge } from './Badge'
import { Skeleton } from './Skeleton'

type Suggestion = Pick<Product, 'id' | 'name_ar' | 'name_en' | 'slug' | 'price' | 'list_price' | 'in_stock' | 'volume'> & {
  image: string | null
  variant_id: number | null
  variant_name_ar: string | null
  variant_name_en: string | null
}

interface SearchSuggestionsDropdownProps {
  query: string
  locale: string
  onSelect: () => void
  anchorRef: React.RefObject<HTMLInputElement | null>
  inline?: boolean
}

export function SearchSuggestionsDropdown(props: SearchSuggestionsDropdownProps) {
  const query = props.query.trim()
  return query.length < 2 ? null : <Suggestions key={query} {...props} query={query} />
}

function Suggestions({ query, locale, onSelect, anchorRef, inline }: SearchSuggestionsDropdownProps) {
  const { i18n } = useLingui()
  const [suggestions, setSuggestions] = useState<Suggestion[]>()
  const [failed, setFailed] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const list = useRef<HTMLDivElement>(null)
  const listId = inline ? 'drawer-suggestions' : 'catalogue-suggestions'

  useEffect(() => {
    const ac = new AbortController()
    const timer = setTimeout(() => {
      fetchApi<Suggestion[]>(`/search/suggest?q=${encodeURIComponent(query)}`, undefined, ac.signal)
        .then(setSuggestions).catch(() => { if (!ac.signal.aborted) setFailed(true) })
    }, 300)
    return () => { clearTimeout(timer); ac.abort() }
  }, [query])

  useLayoutEffect(() => {
    const input = anchorRef.current
    if (!input) return
    const popup = inline ? null : list.current
    const length = suggestions?.length ?? 0
    if (length) {
      input.setAttribute('aria-controls', listId)
      input.setAttribute('aria-expanded', 'true')
    }
    if (activeIndex >= 0) {
      input.setAttribute('aria-activedescendant', `${listId}-${activeIndex}`)
    }
    function handleKey(e: KeyboardEvent) {
      if (e.isComposing) return
      const inList = e.currentTarget === popup
      if (length && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || (inList && (e.key === 'Home' || e.key === 'End')))) {
        e.preventDefault()
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? length - 1
          : e.key === 'ArrowDown' ? Math.min(activeIndex + 1, length - 1) : Math.max(activeIndex - 1, inList ? 0 : -1)
        setActiveIndex(next)
        const option = next === -1 && inline ? input : list.current?.children[next]
        const scroller = inline ? list.current?.closest('dialog') : popup
        if (!option || !scroller) return
        // The listing popup can extend below the viewport even when the input is visible.
        popup?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
        const bounds = scroller.getBoundingClientRect()
        const rect = option.getBoundingClientRect()
        const top = bounds.top + (inline ? parseFloat(getComputedStyle(scroller).scrollPaddingTop) : 0)
        if (rect.bottom > bounds.bottom) scroller.scrollTop += rect.bottom - bounds.bottom
        else if (rect.top < top) scroller.scrollTop -= top - rect.top
      } else if (e.key === 'Enter' && activeIndex >= 0) {
        e.preventDefault()
        list.current?.querySelector<HTMLAnchorElement>('[aria-selected=true]')?.click()
      } else if (e.key === 'Escape') {
        e.preventDefault()
        if (inList) anchorRef.current?.focus()
        onSelect()
      }
    }
    input.addEventListener('keydown', handleKey)
    popup?.addEventListener('keydown', handleKey)
    return () => {
      popup?.removeEventListener('keydown', handleKey)
      input.removeEventListener('keydown', handleKey)
      input.removeAttribute('aria-controls')
      input.setAttribute('aria-expanded', 'false')
      input.removeAttribute('aria-activedescendant')
    }
  }, [activeIndex, suggestions, onSelect, anchorRef, inline, listId])

  const status = failed ? i18n.t('Failed to load products')
    : !suggestions ? i18n.t('Searching...')
    : !suggestions.length ? i18n.t('No products found')
    : i18n.t('Products: {count}', { count: suggestions.length.toLocaleString(locale) })

  return <div className={inline ? 'shop-results' : 'shop-results shop-dropdown'}>
    <p role="status" className={!inline && suggestions?.length ? 'sr-only' : 'shop-search-status'}>{status}</p>
    {!failed && !suggestions && inline && <div className="flex items-center gap-4 py-4" aria-hidden="true">
      <Skeleton className="size-14" /><div className="space-y-2"><Skeleton className="w-32" /><Skeleton className="w-16" /></div>
    </div>}
    {!!suggestions?.length && <div ref={list} id={listId} role="listbox" aria-label={i18n.t('Products')}
      tabIndex={inline ? undefined : 0} aria-activedescendant={!inline && activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
      onFocus={event => {
        if (!inline && activeIndex < 0) {
          event.currentTarget.scrollTop = 0
          setActiveIndex(0)
        }
      }}>
      {suggestions.map((item, index) => {
        const href = `/products/${item.slug}` + (item.variant_id == null ? '' : `?variant=${item.variant_id}`)
        const name = locale === 'ar' ? item.name_ar : item.name_en
        const size = item.variant_id == null ? item.volume : locale === 'ar' ? item.variant_name_ar : item.variant_name_en
        return <StoreLink key={href} id={`${listId}-${index}`} role="option" aria-selected={index === activeIndex}
            className="store-card" to={href} tabIndex={-1}
            onMouseDown={e => { if (e.button === 0 || e.button === 1) e.preventDefault() }}
            onClick={e => { if (!inline && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) onSelect() }}>
            {item.image && <picture>
              <source srcSet={`/imgs/${item.image.replace(/\.[^.]+$/, '')}.webp?w=160`} type="image/webp" />
              <img src={`/imgs/${item.image}`} alt="" width="76" height="76" loading="lazy"
                onError={e => { e.currentTarget.hidden = true }} />
            </picture>}
            <div className="shop-result-copy">
              <strong><bdi>{name || item.name_ar || item.name_en}</bdi></strong>
              {size && <bdi>{size}</bdi>}
              {item.in_stock === false && <Badge>{i18n.t('Sold Out')}</Badge>}
            </div>
            <div className="shop-result-price"><Price item={item} /></div>
          </StoreLink>
      })}
    </div>}
  </div>
}
