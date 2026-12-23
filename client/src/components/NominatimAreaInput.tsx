import { useState, useRef, useEffect, useLayoutEffect } from 'react'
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
  invalid?: boolean
  onPlaceSelected: (details: { area: string; block: string; street: string; building: string; latitude?: number; longitude?: number }) => void
  onAreaChange: (val: string) => void
}

export function NominatimAreaInput({ area, street, block, building, searchPrefix, placeholder, label, invalid, onPlaceSelected, onAreaChange }: NominatimAreaInputProps) {
  useLingui()
  const { locale } = useLocale()
  const [response, setResponse] = useState<PlacePrediction[] | 'failed' | 'loading'>()
  const [holding, setHolding] = useState(false)
  const loading = holding || response === 'loading'
  const results = loading ? undefined : response
  const predictions = Array.isArray(results) ? results : []
  const [activeIndex, setActiveIndex] = useState(-1)
  const abortRef = useRef<AbortController | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const inputId = searchPrefix === undefined ? 'checkout-area' : 'checkout-street'
  const listId = `${inputId}-results`
  const name = label || i18n.t('Area *')
  const open = predictions.length > 0
  const pressing = useRef(false)

  function dismiss() {
    abortRef.current?.abort()
    setHolding(false)
    setResponse(undefined)
    setActiveIndex(-1)
  }

  useEffect(() => () => abortRef.current?.abort(), [])

  // Closing the list can leave the textbox or the next field above a short viewport.
  useLayoutEffect(() => {
    const active = document.activeElement
    if (!open && active instanceof HTMLInputElement && active.closest('.order-address')) {
      active.scrollIntoView({ block: 'nearest' })
    }
  }, [open])

  // A touch becomes a click or a scroll. Keep the layout still until we know
  // which, then show any response if the shopper stayed in this field.
  useLayoutEffect(() => {
    if (!loading && !results) return
    let frame = 0
    function start(event: PointerEvent) {
      if (event.button !== 0) return
      cancelAnimationFrame(frame)
      pressing.current = true
      if (loading) setHolding(true)
    }
    function finish() {
      cancelAnimationFrame(frame)
      pressing.current = false
      if (document.activeElement !== input.current) dismiss()
      else setHolding(false)
    }
    function release() {
      // Disabled controls may not click. Wait for the browser to finish targeting the tap.
      if (pressing.current) frame = requestAnimationFrame(finish)
    }
    const events = new AbortController()
    const options = { capture: true, signal: events.signal }
    document.addEventListener('pointerdown', start, options)
    document.addEventListener('pointerup', release, options)
    // Let the pressed control handle its click before making Search available again.
    document.addEventListener('click', finish, { signal: events.signal })
    document.addEventListener('pointercancel', finish, options)
    return () => { cancelAnimationFrame(frame); pressing.current = false; events.abort() }
  }, [loading, results])

  async function search() {
    const q = [searchPrefix, area].filter(Boolean).join(' ').trim()
    if (q.length < 2 || !area.trim() || loading) return
    input.current?.focus()
    dismiss()
    const controller = new AbortController()
    abortRef.current = controller
    setResponse('loading')
    try {
      const res = await fetch(`/api/places/search?input=${encodeURIComponent(q)}&lang=${locale}`, { signal: controller.signal })
      const json = await res.json() as { ok: boolean; data: PlacePrediction[] }
      if (!controller.signal.aborted) setResponse(json.ok ? json.data : 'failed')
    } catch {
      if (!controller.signal.aborted) setResponse('failed')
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
    <div>
      <label htmlFor={inputId} className="text-sm text-ink-dim mb-1 block"
        onMouseDown={e => { if (document.activeElement === input.current) e.preventDefault() }}>{name}</label>
      <div className="relative">
      <input
        id={inputId}
        ref={input}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
        required
        aria-invalid={invalid}
        aria-describedby={invalid ? 'address-error' : undefined}
        onBlur={() => { if (!pressing.current) dismiss() }}
        value={area}
        onChange={(e) => {
          dismiss()
          onAreaChange(e.target.value)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault()
            const next = e.key === 'ArrowDown' ? Math.min(activeIndex + 1, predictions.length - 1) : Math.max(activeIndex - 1, -1)
            setActiveIndex(next)
            const target = next < 0 ? input.current : document.getElementById(`${listId}-${next}`)
            target?.scrollIntoView({ block: 'nearest' })
          } else if (e.key === 'Enter' && activeIndex >= 0 && predictions[activeIndex]) {
            e.preventDefault()
            selectPlace(predictions[activeIndex])
          } else if (e.key === 'Enter') { e.preventDefault(); void search() }
          else if (e.key === 'Escape') dismiss()
        }}
        placeholder={placeholder || i18n.t('Search area (e.g. Salmiya)...')}
        className="shared-input w-full border border-border ps-[14px] pe-11 py-[10px] bg-bg text-ink"
        autoComplete="off"
      />
      <button type="button" className="absolute end-0 inset-y-0 w-11 grid place-items-center"
        disabled={!area.trim()} aria-disabled={loading || undefined} tabIndex={loading ? -1 : undefined}
        onMouseDown={e => { if (loading) e.preventDefault() }} onClick={search} aria-label={`${i18n.t('Search...')} ${name}`}>
        {loading ? i18n.t('...') : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="M15 15l6 6"/></svg>}
      </button>
      </div>
      <p role="status" className={results && !open ? 'text-sm' : 'sr-only'}>
        {loading ? i18n.t('Searching...') : results === 'failed' ? i18n.t('Failed to load data') : results && i18n.t('Address results: {count}', { count: predictions.length })}
      </p>
      {open && (
        <div className="mt-2 bg-surface border border-border">
        <ul role="listbox" id={listId} aria-label={name}>
          {predictions.map((p, i) => (
            <li
              key={p.place_id}
              id={`${listId}-${i}`} role="option" aria-selected={i === activeIndex}
              onMouseDown={e => e.preventDefault()}
              onClick={() => selectPlace(p)}
              className="min-h-11 scroll-my-4 px-4 py-2 text-sm cursor-pointer border-b border-border text-ink hover:bg-bg aria-selected:outline-2 aria-selected:-outline-offset-2 aria-selected:outline-primary"
            >
              <span className="font-medium block truncate">{p.description.split(',')[0]}</span>
              <span className="text-xs text-ink-muted block truncate">{subText(p)}</span>
            </li>
          ))}
        </ul>
        <p className="px-3 py-2 text-xs text-ink-muted">{i18n.t('OpenStreetMap')}</p>
        </div>
      )}
    </div>
  )
}
