import { useState, useRef, useEffect } from 'react'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'

interface PlacePrediction {
  place_id: string
  description: string
  main_text: string
  secondary_text: string
}

interface PlaceDetails {
  area: string
  block: string
  street: string
  building: string
}

interface GooglePlacesInputProps {
  onPlaceSelected: (details: { area: string; block: string; street: string; building: string; label: string }) => void
}

export function GooglePlacesInput({ onPlaceSelected }: GooglePlacesInputProps) {
  useLingui()
  const [query, setQuery] = useState('')
  const [predictions, setPredictions] = useState<PlacePrediction[]>([])
  const [loading, setLoading] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const [selected, setSelected] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const timerRef = useRef(0)

  useEffect(() => {
    if (query.trim().length < 3) { setPredictions([]); return }
    setLoading(true)
    clearTimeout(timerRef.current)
    timerRef.current = setTimeout(async () => {
      if (abortRef.current) abortRef.current.abort()
      const controller = new AbortController()
      abortRef.current = controller
      try {
        const res = await fetch(`/api/places/autocomplete?input=${encodeURIComponent(query)}`, { signal: controller.signal })
        const json = await res.json() as { ok: boolean; data: PlacePrediction[] }
        setPredictions(json.ok ? json.data : [])
        setActiveIndex(-1)
      } catch {  }
      setLoading(false)
    }, 300)
    return () => clearTimeout(timerRef.current)
  }, [query])

  async function selectPlace(placeId: string, description: string) {
    setSelected(true)
    setQuery(description)
    setPredictions([])
    try {
      const res = await fetch(`/api/places/details?place_id=${encodeURIComponent(placeId)}`)
      const json = await res.json() as { ok: boolean; data: PlaceDetails & { formatted_address: string } }
      if (json.ok) {
        onPlaceSelected({
          area: json.data.area || '',
          block: json.data.block || '',
          street: json.data.street || '',
          building: json.data.building || '',
          label: json.data.area || description.split(',')[0],
        })
      }
    } catch {}
  }

  return (
    <div className="relative mb-3">
      <input
        ref={inputRef}
        type="text"
        value={query}
        onChange={(e) => { setQuery(e.target.value); setSelected(false) }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActiveIndex((p) => Math.min(p + 1, predictions.length - 1)) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveIndex((p) => Math.max(p - 1, -1)) }
          else if (e.key === 'Enter' && activeIndex >= 0 && predictions[activeIndex]) {
            e.preventDefault()
            selectPlace(predictions[activeIndex].place_id, predictions[activeIndex].description)
          }
          else if (e.key === 'Escape') setPredictions([])
        }}
        placeholder={i18n.t('Search your address...')}
        className="w-full border border-border rounded-sm px-[14px] py-[10px] bg-bg text-ink focus:outline-none focus:border-primary"
      />
      {loading && <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-ink-dim">{i18n.t('Searching...')}</span>}
      {predictions.length > 0 && !selected && (
        <ul ref={listRef} className="absolute z-50 left-0 right-0 top-full mt-1 bg-surface border border-border rounded-md shadow-lg max-h-56 overflow-y-auto">
          {predictions.map((p, i) => (
            <li
              key={p.place_id}
              onMouseDown={(e) => { e.preventDefault(); selectPlace(p.place_id, p.description) }}
              onMouseEnter={() => setActiveIndex(i)}
              className={`px-4 py-2.5 text-sm cursor-pointer border-b border-border last:border-b-0 ${i === activeIndex ? 'bg-primary/10 text-primary' : 'text-ink hover:bg-surface-alt'}`}
            >
              <span className="font-medium block truncate">{p.main_text}</span>
              <span className="text-xs text-ink-dim block truncate">{p.secondary_text}</span>
            </li>
          ))}
          <li className="px-3 py-2 text-xs text-ink-dim flex items-center gap-1">
            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z"/><circle cx="12" cy="9" r="3"/></svg>
            {i18n.t('Powered by Google')}
          </li>
        </ul>
      )}
    </div>
  )
}
