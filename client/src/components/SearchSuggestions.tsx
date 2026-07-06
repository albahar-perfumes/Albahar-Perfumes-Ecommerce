import { useEffect, useState, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { getTokenFromStorage } from '../lib/api/core'

interface Suggestion {
  name_ar: string
  name_en: string
  slug: string
  price: number
  image: string | null
}

export function useSuggestions(query: string) {
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  const [loading, setLoading] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout>>(0)

  const fetchSuggestions = useCallback(async (q: string) => {
    if (abortRef.current) abortRef.current.abort()
    if (q.trim().length < 2) { setSuggestions([]); setLoading(false); return }
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    try {
      const token = getTokenFromStorage()
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (token) headers['Authorization'] = `Bearer ${token}`
      const res = await fetch(`/api/search/suggest?q=${encodeURIComponent(q)}`, { signal: controller.signal, credentials: 'include', headers })
      if (!res.ok) { setSuggestions([]); return }
      const json = await res.json() as { ok: boolean; data: Suggestion[] }
      setSuggestions(json.ok ? json.data : [])
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setSuggestions([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    clearTimeout(timerRef.current)
    if (query.trim().length < 2) { setSuggestions([]); setLoading(false); return }
    setLoading(true)
    timerRef.current = setTimeout(() => {
      fetchSuggestions(query)
    }, 500)
    return () => {
      clearTimeout(timerRef.current)
      abortRef.current?.abort()
    }
  }, [query, fetchSuggestions])

  const clear = useCallback(() => setSuggestions([]), [])

  return { suggestions, loading, clear }
}

interface SearchSuggestionsDropdownProps {
  suggestions: Suggestion[]
  loading: boolean
  visible: boolean
  locale: string
  onSelect: () => void
  anchorRef: React.RefObject<HTMLInputElement | null>
}

export function SearchSuggestionsDropdown({ suggestions, loading, visible, locale, onSelect, anchorRef }: SearchSuggestionsDropdownProps) {
  const navigate = useNavigate()
  const [pos, setPos] = useState({ top: 0, left: 0, width: 0 })
  const [activeIndex, setActiveIndex] = useState(-1)

  useEffect(() => {
    setActiveIndex(-1)
  }, [suggestions])

  useEffect(() => {
    if (!visible || !anchorRef.current) return
    const el = anchorRef
    function update() {
      if (!el.current) return
      const r = el.current.getBoundingClientRect()
      setPos({ top: r.bottom + 4, left: r.left, width: r.width })
    }
    update()
    const observer = new ResizeObserver(update)
    if (el.current) observer.observe(el.current)
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('resize', update)
      observer.disconnect()
    }
  }, [visible, anchorRef])

  useEffect(() => {
    if (!visible) { setActiveIndex(-1); return }
    function handleKey(e: KeyboardEvent) {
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
        anchorRef.current?.blur()
      }
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [visible, activeIndex, suggestions, navigate, onSelect, anchorRef])

  if (!visible || (suggestions.length === 0 && !loading)) return null

  return createPortal(
    <ul role="listbox" className="fixed bg-surface border border-border rounded-md shadow-lg z-[100] max-h-64 overflow-y-auto" style={{ top: pos.top, left: pos.left, minWidth: Math.max(pos.width, 320) }}>
      {loading && suggestions.length === 0 && (
        <li className="px-4 py-3 text-sm text-ink-dim">{locale === 'ar' ? 'جاري البحث...' : 'Searching...'}</li>
      )}
      {suggestions.map((s, i) => (
        <li
          key={s.slug}
          role="option"
          aria-selected={i === activeIndex}
          onMouseDown={(e) => { e.preventDefault(); navigate(`/products/${s.slug}`); onSelect() }}
          onMouseEnter={() => setActiveIndex(i)}
          className={`flex items-center gap-3 px-4 py-2.5 text-sm cursor-pointer border-b border-border last:border-b-0 ${i === activeIndex ? 'bg-primary/10 text-primary' : 'text-ink hover:bg-surface-alt'}`}
        >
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
            <span className="text-ink-dim text-xs">{s.price.toFixed(3)} KWD</span>
          </div>
        </li>
      ))}
    </ul>,
    document.body,
  )
}
