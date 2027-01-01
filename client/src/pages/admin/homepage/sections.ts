import { createContext, useContext } from 'react'
import type { useAdminFetch } from '../../../hooks/useAdminFetch'
import type { Category } from '../../../lib/types'
import { houseHero, type Bilingual, type HomeSection, type ProductChoice } from '../../../lib/api/homepage'
import type { Slot } from './CampaignMedia'

export const InvalidField = createContext<string | undefined>(undefined)

// The editor loads the catalogue once and shares it with every section's fields.
export const Catalogue = createContext<ReturnType<typeof useAdminFetch<[Category[], ProductChoice[]]>> | null>(null)
export function useCatalogue() { return useContext(Catalogue)! }

/** A ref for Retry, which disappears while its request runs. The nearest group holds the keyboard focus until Retry returns. */
export function keepFocus(button: HTMLButtonElement) {
  const group = button.closest<HTMLElement>('[role=group]') ?? button.closest('.he-group')!.querySelector<HTMLElement>('[role=group]')!
  if (document.activeElement === group) button.focus({ preventScroll: true })
  return () => { if (document.activeElement === button) group.focus({ preventScroll: true }) }
}

/** Focuses a field that staff must complete. A list that has not loaded is disabled, so its group takes the focus. */
export function focusField(field?: HTMLElement | null) {
  (field?.matches(':disabled') ? field.closest('.he-group')?.querySelector<HTMLElement>('[role=group]') : field)?.focus()
}

/** A ref for the publish bar. Large text can make it too tall to stay fixed over the fields, so it joins the page. */
export function measurePublishBar(bar: HTMLDivElement) {
  const style = document.documentElement.style
  const measure = (resized: boolean) => {
    const height = bar.offsetHeight, field = document.activeElement
    const header = document.querySelector('header')?.offsetHeight ?? 0
    if (height + 80 > window.innerHeight * 0.58 - header) bar.toggleAttribute('data-in-flow', true)
    // A shorter status leaves the bar in the page, because fixing it again could cover the field staff are typing in.
    else if (resized && !(field?.matches('.he-details :is(input, select, textarea)') && field.getBoundingClientRect().bottom > window.innerHeight - height)) bar.removeAttribute('data-in-flow')
    style.setProperty('--purchase-height', `${getComputedStyle(bar).position === 'fixed' ? height : 0}px`)
  }
  // Moving the bar can resize it, so wait for the next frame.
  let frame = 0
  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => measure(false))
  })
  const resize = () => measure(true)
  observer.observe(bar)
  window.addEventListener('resize', resize)
  measure(false)
  return () => {
    observer.disconnect()
    cancelAnimationFrame(frame)
    window.removeEventListener('resize', resize)
    style.removeProperty('--purchase-height')
  }
}

export type IllustratedSection = Extract<HomeSection, { type: 'hero' | 'banner' | 'text-image' }>
export function hasImages(section: HomeSection): section is IllustratedSection {
  return section.type === 'hero' || section.type === 'banner' || section.type === 'text-image'
}

export function newSection(type: HomeSection['type']): HomeSection {
  const title = { ar: '', en: '' }
  const base = { title, desk: null, mobile: null }
  switch (type) {
    case 'hero': return { type, hidden: false, content: houseHero }
    case 'faq': return { type, hidden: false, content: { title, items: [{ question: title, answer: title }] } }
    case 'banner': return { type, hidden: false, content: { ...base, cta: title, destination: { type: 'all' } } }
    case 'text-image': return { type, hidden: false, content: { ...base, text: title } }
    case 'product-row': return { type, hidden: false, content: { title, source: 'chosen', ids: [], category: null, count: 4 } }
    case 'reviews': return { type, hidden: false, content: { title, count: 3 } }
    case 'library': return { type, hidden: false, content: { title, source: 'chosen', ids: [], count: 4 } }
  }
}

export const isBlank = (text: string) => !/[^\s\p{Cf}]/u.test(text)

export function missingField(section: HomeSection): { name: string; slot?: Slot } | undefined {
  const missing = (name: string, pair: Bilingual, slot?: Slot) => {
    for (const lang of ['ar', 'en'] as const) if (isBlank(pair[lang])) return { name: `${name}-${lang}`, slot }
  }
  if (section.type === 'hero') {
    const h = section.content
    const pair = (key: 'title' | 'alt' | 'cta') => ({ ar: h.ar[key], en: h.en[key] })
    return missing('title', pair('title')) || (h.text && missing('text', h.text)) || missing('cta', pair('cta')) ||
      missing('alt-desk', pair('alt'), 'desk') || (h.mobile?.alt && missing('alt-mobile', h.mobile.alt, 'mobile')) ||
      (h.kind === 'video' && !h.desk.video ? { name: 'he-desk-video', slot: 'desk' } : undefined)
  }
  const title = missing('title', section.content.title)
  if (title) return title
  if (section.type === 'reviews') return
  if (section.type === 'library') return section.content.source === 'chosen' && !section.content.ids.length ? { name: 'add-book' } : undefined
  if (section.type === 'product-row') {
    const { source, ids, category } = section.content
    if (source === 'chosen' && !ids.length) return { name: 'add-product' }
    return source === 'category' && category === null ? { name: 'category' } : undefined
  }
  if (section.type === 'faq') {
    for (const [i, { question, answer }] of section.content.items.entries()) {
      const field = missing(`question-${i}`, question) || (answer !== 'returns' && missing(`answer-${i}`, answer))
      if (field) return field
    }
    return
  }
  const { desk, mobile } = section.content
  return (section.type === 'banner' ? missing('cta', section.content.cta) : missing('text', section.content.text)) ||
    (!desk ? { name: 'he-desk-poster', slot: 'desk' } : missing('alt-desk', desk.alt, 'desk')) ||
    (mobile ? missing('alt-mobile', mobile.alt, 'mobile') : undefined)
}
