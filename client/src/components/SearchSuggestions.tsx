import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate } from 'react-router-dom'
import { fetchApi } from '../lib/api/core'
import { i18n } from '@lingui/core'
import type { Product } from '../lib/types'
import { Price } from './Price'

type Suggestion = Pick<Product, 'name_ar' | 'name_en' | 'slug' | 'price' | 'list_price'> & { image: string | null }

interface SearchSuggestionsDropdownProps {
  query: string
  locale: string
  onSelect: () => void
  anchorRef: React.RefObject<HTMLInputElement | null>
}

export function SearchSuggestionsDropdown(props: SearchSuggestionsDropdownProps) {
  const query = props.query.trim()
  return query.length < 2 ? null : <Suggestions key={query} {...props} query={query} />
}

function Suggestions({ query, locale, onSelect, anchorRef }: SearchSuggestionsDropdownProps) {
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  const [loading, setLoading] = useState(true)
  const navigate = useNavigate()
  const [pos, setPos] = useState({ top: 0, left: 0, width: 0 })
  const [activeIndex, setActiveIndex] = useState(-1)

  useEffect(() => {
    const ac = new AbortController()
    const timer = setTimeout(() => {
      fetchApi<Suggestion[]>(`/search/suggest?q=${encodeURIComponent(query)}`, undefined, ac.signal)
        .then(setSuggestions).catch(() => setSuggestions([])).finally(() => setLoading(false))
    }, 500)
    return () => { clearTimeout(timer); ac.abort() }
  }, [query])

  useEffect(() => {
    const el = anchorRef.current
    if (!el) return
    function update() {
      if (!el) return
      const r = el.getBoundingClientRect()
      setPos({ top: r.bottom + 4, left: r.left, width: r.width })
    }
    const observer = new ResizeObserver(update)
    observer.observe(el)
    window.addEventListener('scroll', update, true)
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
      observer.disconnect()
    }
  }, [anchorRef])

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.target !== anchorRef.current) return
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setActiveIndex((prev) => Math.min(prev + 1, suggestions.length - 1))
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        setActiveIndex((prev) => Math.max(prev - 1, -1))
      } else if (e.key === 'Enter' && activeIndex >= 0 && suggestions[activeIndex]) {
        e.preventDefault()
        navigate(`/products/${suggestions[activeIndex].slug}`)
        onSelect()
      } else if (e.key === 'Escape') {
        e.preventDefault()
        onSelect()
      }
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [activeIndex, suggestions, navigate, onSelect, anchorRef])

  if (!pos.width || (suggestions.length === 0 && !loading)) return null

  return createPortal(
    <ul role="listbox" className="fixed bg-surface border border-border rounded-md shadow-lg z-[100] max-h-64 overflow-y-auto" style={pos}>
      {loading && suggestions.length === 0 && (
        <li className="px-4 py-3 text-sm text-ink-dim">{i18n.t('Searching...')}</li>
      )}
      {suggestions.map((s, i) => (
        <li
          key={s.slug}
          role="option"
          aria-selected={i === activeIndex}
          onMouseEnter={() => setActiveIndex(i)}
          className={`border-b border-border last:border-b-0 ${i === activeIndex ? 'bg-primary/10 text-primary' : 'text-ink hover:bg-surface-alt'}`}
        >
          <Link to={`/products/${s.slug}`} className="flex items-center gap-3 px-4 py-2.5 text-sm" tabIndex={-1}
            onMouseDown={e => { if (e.button === 0 || e.button === 1) e.preventDefault() }}
            onClick={e => { if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) onSelect() }}>
          {s.image && (
            <picture>
              <source srcSet={`/imgs/${s.image.replace(/\.[^.]+$/, '')}.webp?w=80`} type="image/webp" width="40" height="40" />
              <img src={`/imgs/${s.image}`} alt="" className="w-10 h-10 rounded object-cover shrink-0 bg-surface-alt" loading="lazy" width="40" height="40" />
            </picture>
          )}
          <div className="min-w-0 flex-1">
            <span className="block truncate" dir={locale === 'ar' ? 'rtl' : 'ltr'}>
              {locale === 'ar' ? s.name_ar : s.name_en}
            </span>
            <span className="text-ink-dim text-xs"><Price item={s} /></span>
          </div>
          </Link>
        </li>
      ))}
    </ul>,
    document.body,
  )
}
