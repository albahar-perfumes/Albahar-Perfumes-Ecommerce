import type { CampaignPage, HeroCrop, HomeItems, HomeSection, HomeView, HomepageEditor, RowSource } from '../../../../server/lib/homepage'
import { fetchApi } from './core'
import type { Product } from '../types'

export type { HeroCrop, HomeHero, HomepageEditor, HeroDestination, HomeSection, HomeRow, HomeReviews, HomeReview, WrittenSection, Bilingual } from '../../../../server/lib/homepage'
export { houseHero, houseFilm, originalSections, sectionLimit, questionLimit, rowLimit, houseScent, pageTooLarge, fillSections, pageImage } from '../../../../server/lib/homepage'

// A Sale row names the size its price belongs to.
export type HomeProduct = Product & { variant_id?: number | null; variant_name_ar?: string | null; variant_name_en?: string | null }
export type HomeViewSection = HomeView<HomeProduct>
export type HomepageItems = HomeItems<HomeProduct>

export function getHomeSections(signal?: AbortSignal) {
  return fetchApi<HomeViewSection[]>('/homepage', undefined, signal)
}

export function getCampaignPage(slug: string, signal: AbortSignal) {
  return fetchApi<CampaignPage<HomeProduct>>(`/pages/${encodeURIComponent(slug)}`, undefined, signal)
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
  return fetchApi<HomeViewSection[]>('/admin/homepage/preview/read', { method: 'POST', body: JSON.stringify({ token }) }, signal)
}

export function getHomepageItems(rows: RowSource[], signal: AbortSignal) {
  return fetchApi<HomepageItems>('/admin/homepage/items', { method: 'POST', body: JSON.stringify({ rows }) }, signal)
}

export function uploadHomepageMedia(file: File) {
  const form = new FormData()
  form.append('file', file)
  return fetchApi<HeroCrop>('/admin/homepage/upload', { method: 'POST', body: form })
}
