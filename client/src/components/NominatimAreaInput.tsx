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
  const [typedValue, setTypedValue] = useState(area)
  const abortRef = useRef<AbortController | null>(null)
  const timerRef = useRef(0)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setPredictions([])
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [])

  useEffect(() => {
    setTypedValue(area)
  }, [area])

  const effectiveValue = searchPrefix ? (typedValue && typedValue !== area ? typedValue : area) : (typedValue || area)

  useEffect(() => {
    const q = searchPrefix ? `${searchPrefix} ${typedValue}`.trim() : typedValue.trim()
    if (q.length < 2 || (searchPrefix && typedValue.trim().length < 2)) { setPredictions([]); return }
    setLoading(true)
    clearTimeout(timerRef.current)
    timerRef.current = setTimeout(async () => {
      if (abortRef.current) abortRef.current.abort()
      const controller = new AbortController()
      abortRef.current = controller
      try {
        const res = await fetch(`/api/places/autocomplete?input=${encodeURIComponent(q)}&lang=${locale}`, { signal: controller.signal })
        const json = await res.json() as { ok: boolean; data: PlacePrediction[] }
        setPredictions(json.ok ? json.data : [])
        setActiveIndex(-1)
      } catch {}
      setLoading(false)
    }, 300)
    return () => clearTimeout(timerRef.current)
  }, [typedValue, searchPrefix])

  function selectPlace(p: PlacePrediction) {
    const addr = p.address || {}
    const part = (i: number) => p.description.split(',').map(s => s.trim())[i] || ''
    // Capture the real geocoded coordinates from Nominatim — this is what
    // makes the delivery fee estimate accurate (a precise point instead of
    // a rough per-area guess). Previously these were discarded entirely,
    // which meant every fee estimate fell back to an imprecise centroid or
    // failed outright and defaulted to the flat delivery fee.
    const latitude = p.lat ? Number(p.lat) : undefined
    const longitude = p.lon ? Number(p.lon) : undefined
    onPlaceSelected({
      area: addr.suburb || addr.neighbourhood || addr.city_district || addr.city || addr.town || addr.county || part(1) || typedValue,
      block: addr.house_number || block,
      street: addr.road || addr.pedestrian || street,
      building: addr.building || building,
      latitude: Number.isFinite(latitude) ? latitude : undefined,
      longitude: Number.isFinite(longitude) ? longitude : undefined,
    })
    setPredictions([])
  }

  function subText(p: PlacePrediction): string {
    const a = p.address || {}
    const parts = [a.city || a.town, a.state, a.country].filter(Boolean)
    return parts.length > 0 ? parts.join(', ') : p.description
  }

  const displayValue = searchPrefix && effectiveValue.startsWith(searchPrefix + ' ') ? effectiveValue.slice(searchPrefix.length + 1) : effectiveValue

  return (
    <div className="relative" ref={containerRef}>
      <label className="text-sm text-ink-dim mb-1 block">{label || i18n.t('Area *')}</label>
      <input
        type="text"
        value={displayValue}
        onChange={(e) => {
          setTypedValue(e.target.value)
          onAreaChange(e.target.value)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActiveIndex((p) => Math.min(p + 1, predictions.length - 1)) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveIndex((p) => Math.max(p - 1, -1)) }
          else if (e.key === 'Enter' && activeIndex >= 0 && predictions[activeIndex]) {
            e.preventDefault()
            selectPlace(predictions[activeIndex])
          } else if (e.key === 'Escape') setPredictions([])
        }}
        placeholder={placeholder || i18n.t('Search area (e.g. Salmiya)...')}
        className="w-full border border-border rounded-sm px-[14px] py-[10px] bg-bg text-ink focus:outline-none focus:border-primary"
        autoComplete="off"
      />
      {loading && (
        <span className="absolute right-3 top-[30px] text-xs text-ink-dim pointer-events-none">{i18n.t('...')}</span>
      )}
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
