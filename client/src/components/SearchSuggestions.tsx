import { useEffect, useState, useRef, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { getTokenFromStorage } from '../lib/api/core'

interface Suggestion {
  name_ar: string
  name_en: string
  slug: string
}

export function useSuggestions(query: string) {
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  const [loading, setLoading] = useState(false)
  const abortRef = useRef<AbortController | null>(null)

  const fetchSuggestions = useCallback(async (q: string) => {
    if (abortRef.current) abortRef.current.abort()
    if (q.trim().length < 2) { setSuggestions([]); return }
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
    fetchSuggestions(query)
    return () => { abortRef.current?.abort() }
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
  inputRef?: React.RefObject<HTMLInputElement | null>
}

export function SearchSuggestionsDropdown({ suggestions, loading, visible, locale, onSelect, inputRef }: SearchSuggestionsDropdownProps) {
  const navigate = useNavigate()
  const listRef = useRef<HTMLUListElement>(null)
  const [activeIndex, setActiveIndex] = useState(-1)

  useEffect(() => {
    setActiveIndex(-1)
  }, [suggestions])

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
        onSelect()
        inputRef?.current?.blur()
      }
      if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault()
      }
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [visible, activeIndex, suggestions, navigate, onSelect, inputRef])

  if (!visible || (suggestions.length === 0 && !loading)) return null

  return (
    <ul ref={listRef} role="listbox" className="absolute top-full left-0 right-0 mt-1 bg-surface border border-border rounded-md shadow-lg z-50 max-h-64 overflow-y-auto">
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
          className={`px-4 py-2.5 text-sm cursor-pointer border-b border-border last:border-b-0 ${i === activeIndex ? 'bg-primary/10 text-primary' : 'text-ink hover:bg-surface-alt'}`}
        >
          <span className="block truncate" dir={locale === 'ar' ? 'rtl' : 'ltr'}>
            {locale === 'ar' ? s.name_ar : s.name_en}
          </span>
        </li>
      ))}
    </ul>
  )
}
