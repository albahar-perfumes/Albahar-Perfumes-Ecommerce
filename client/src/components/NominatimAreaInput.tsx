import { useState, useRef, useEffect } from 'react'
import { useLingui } from '@lingui/react'
import { useLocale } from '../contexts/LocaleContext'
import { i18n } from '@lingui/core'

interface PlacePrediction {
  place_id: string
  description: string
  address: Record<string, string>
  lat?: string
  lon?: string
}

interface NominatimAreaInputProps {
  area: string
  street: string
  block: string
  building: string
  searchPrefix?: string
  placeholder?: string
  label?: string
  onPlaceSelected: (details: { area: string; block: string; street: string; building: string; latitude?: number; longitude?: number }) => void
  onAreaChange: (val: string) => void
}

export function NominatimAreaInput({ area, street, block, building, searchPrefix, placeholder, label, onPlaceSelected, onAreaChange }: NominatimAreaInputProps) {
  useLingui()
  const { locale } = useLocale()
  const [predictions, setPredictions] = useState<PlacePrediction[]>([])
  const [loading, setLoading] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const abortRef = useRef<AbortController | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const inputId = searchPrefix === undefined ? 'checkout-area' : 'checkout-street'

  function dismiss() {
    abortRef.current?.abort()
    setLoading(false)
    setPredictions([])
    setActiveIndex(-1)
  }

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        dismiss()
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => { document.removeEventListener('mousedown', handleClick); abortRef.current?.abort() }
  }, [])

  async function search() {
    const q = [searchPrefix, area].filter(Boolean).join(' ').trim()
    if (q.length < 2 || !area.trim() || loading) return
    dismiss()
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    try {
      const res = await fetch(`/api/places/search?input=${encodeURIComponent(q)}&lang=${locale}`, { signal: controller.signal })
      const json = await res.json() as { ok: boolean; data: PlacePrediction[] }
      if (!controller.signal.aborted) setPredictions(json.ok ? json.data : [])
    } catch {
      if (!controller.signal.aborted) setPredictions([])
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }

  function selectPlace(p: PlacePrediction) {
    const addr = p.address || {}
    const latitude = p.lat ? Number(p.lat) : undefined
    const longitude = p.lon ? Number(p.lon) : undefined
    onPlaceSelected({
      area: addr.suburb || addr.neighbourhood || addr.city_district || searchPrefix || addr.city || addr.town || addr.county || (searchPrefix === undefined ? area : ''),
      block,
      street: addr.road || addr.pedestrian || street,
      building: addr.house_number || addr.building || building,
      latitude: Number.isFinite(latitude) ? latitude : undefined,
      longitude: Number.isFinite(longitude) ? longitude : undefined,
    })
    dismiss()
  }

  function subText(p: PlacePrediction): string {
    const a = p.address || {}
    const parts = [a.city || a.town, a.state, a.country].filter(Boolean)
    return parts.length > 0 ? parts.join(', ') : p.description
  }

  return (
    <div className="relative" ref={containerRef}>
      <label htmlFor={inputId} className="text-sm text-ink-dim mb-1 block">{label || i18n.t('Area *')}</label>
      <div className="relative">
      <input
        id={inputId}
        type="text"
        value={area}
        onChange={(e) => {
          dismiss()
          onAreaChange(e.target.value)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActiveIndex((p) => Math.min(p + 1, predictions.length - 1)) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveIndex((p) => Math.max(p - 1, -1)) }
          else if (e.key === 'Enter' && activeIndex >= 0 && predictions[activeIndex]) {
            e.preventDefault()
            selectPlace(predictions[activeIndex])
          } else if (e.key === 'Enter') { e.preventDefault(); void search() }
          else if (e.key === 'Escape') dismiss()
        }}
        placeholder={placeholder || i18n.t('Search area (e.g. Salmiya)...')}
        className="w-full border border-border rounded-sm ps-[14px] pe-11 py-[10px] bg-bg text-ink focus:outline-none focus:border-primary"
        autoComplete="off"
      />
      <button type="button" className="absolute end-0 inset-y-0 w-11 grid place-items-center" onClick={search} disabled={loading || !area.trim()} aria-label={`${i18n.t('Search...')} ${label || i18n.t('Area *')}`}>
        {loading ? i18n.t('...') : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="M15 15l6 6"/></svg>}
      </button>
      </div>
      {predictions.length > 0 && (
        <ul className="absolute z-50 left-0 right-0 top-full mt-1 bg-surface border border-border rounded-md shadow-lg max-h-52 overflow-y-auto">
          {predictions.map((p, i) => (
            <li
              key={p.place_id}
              onMouseDown={(e) => { e.preventDefault(); selectPlace(p) }}
              onMouseEnter={() => setActiveIndex(i)}
              className={`px-4 py-2 text-sm cursor-pointer border-b border-border last:border-b-0 ${i === activeIndex ? 'bg-primary/10 text-primary' : 'text-ink hover:bg-surface-alt'}`}
            >
              <span className="font-medium block truncate">{p.description.split(',')[0]}</span>
              <span className="text-xs text-ink-dim block truncate">{subText(p)}</span>
            </li>
          ))}
          <li className="px-3 py-2 text-xs text-ink-dim">{i18n.t('OpenStreetMap')}</li>
        </ul>
      )}
    </div>
  )
}
