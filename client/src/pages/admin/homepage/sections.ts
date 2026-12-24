import { createContext } from 'react'
import { houseHero, type Bilingual, type HomeSection } from '../../../lib/api/homepage'
import type { Slot } from './CampaignMedia'

export const InvalidField = createContext<string | undefined>(undefined)

export function newSection(type: HomeSection['type']): HomeSection {
  const title = { ar: '', en: '' }
  const base = { title, desk: null, mobile: null }
  switch (type) {
    case 'hero': return { type, hidden: false, content: houseHero }
    case 'faq': return { type, hidden: false, content: { title, items: [{ question: title, answer: title }] } }
    case 'banner': return { type, hidden: false, content: { ...base, cta: title, destination: { type: 'all' } } }
    case 'text-image': return { type, hidden: false, content: { ...base, text: title } }
  }
}

export function missingField(section: HomeSection): { name: string; slot?: Slot } | undefined {
  const missing = (name: string, pair: Bilingual, slot?: Slot) => {
    for (const lang of ['ar', 'en'] as const) if (!/[^\s\p{Cf}]/u.test(pair[lang])) return { name: `${name}-${lang}`, slot }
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
