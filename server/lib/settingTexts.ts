import type { Bilingual } from './homepage.js'

/** Matches one character that people can see. DI covers characters that browsers draw as nothing, and U+2800 is a blank Braille cell. */
export const visibleCharacter = '[^\\s\\p{Cf}\\p{Cc}\\p{DI}\\u2800]'
const seen = new RegExp(visibleCharacter, 'u')
export const visible = (text: string) => seen.test(text)
/** Square brackets mark a missing detail, which must never reach shoppers. */
export const bracketless = (text: string) => !/[[\]]/.test(text)
export const finished = (text: string) => bracketless(text) && visible(text)

type Texts = Partial<Record<'deliveryEstimate' | 'shipping' | 'returns', Partial<Bilingual>>
  & { announcement: Partial<Bilingual> & { enabled?: boolean }; popularSearches: Bilingual[] }>

/** Empties the texts that staff still have to finish, turns off an unfinished announcement and leaves out unfinished searches. */
export function shopTexts<T extends Texts>(settings: T): T {
  const shown = (text = '') => finished(text) ? text : ''
  const texts: Texts = {}
  for (const key of ['deliveryEstimate', 'shipping', 'returns'] as const) {
    const text = settings[key]
    if (text) texts[key] = { ar: shown(text.ar), en: shown(text.en) }
  }
  const { announcement, popularSearches } = settings
  // A turned-off bar still reaches the page data, so its unfinished text must go too.
  if (announcement && !(finished(announcement.ar ?? '') && finished(announcement.en ?? ''))) {
    texts.announcement = { ...announcement, enabled: false, ar: shown(announcement.ar), en: shown(announcement.en) }
  }
  if (popularSearches) texts.popularSearches = popularSearches.filter(term => finished(term.ar) && finished(term.en))
  return { ...settings, ...texts }
}
