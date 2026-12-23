import type { HeroCrop, HomeSection, HomepageEditor } from '../../../../server/lib/homepage'
import { fetchApi } from './core'

export type { HeroCrop, HomeHero, HomepageEditor, HeroDestination, HomeSection, Bilingual } from '../../../../server/lib/homepage'
export { houseHero, houseFilm, originalSections, sectionLimit, questionLimit, houseScent, pageTooLarge } from '../../../../server/lib/homepage'

export function getHomeSections(signal?: AbortSignal) {
  return fetchApi<HomeSection[]>('/homepage', undefined, signal)
}

export function getHomepageEditor(signal: AbortSignal) {
  return fetchApi<HomepageEditor>('/admin/homepage', undefined, signal)
}

export function updateHomepage(action: 'draft' | 'publish' | 'restore' | 'discard', revision: number, sections?: HomeSection[]) {
  return fetchApi<HomepageEditor>(`/admin/homepage/${action}`, { method: 'POST', body: JSON.stringify({ revision, sections }) })
}

export function createHomepagePreview(revision: number) {
  return fetchApi<{ token: string }>('/admin/homepage/preview', { method: 'POST', body: JSON.stringify({ revision }) })
}

export function readHomepagePreview(token: string, signal: AbortSignal) {
  return fetchApi<HomeSection[]>('/admin/homepage/preview/read', { method: 'POST', body: JSON.stringify({ token }) }, signal)
}

export function uploadHomepageMedia(file: File) {
  const form = new FormData()
  form.append('file', file)
  return fetchApi<HeroCrop>('/admin/homepage/upload', { method: 'POST', body: form })
}
