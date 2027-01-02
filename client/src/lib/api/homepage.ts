import type { CampaignPage, HeroCrop, HomeItems, HomeSection, HomeView, PageEditor, PageSearch, PageSummary, ProductChoice, RowSource } from '../../../../server/lib/homepage'
import { originalSections } from '../../../../server/lib/homepage'
import { fetchApi, HttpError, request } from './core'
import type { ApiResponse, Product } from '../types'

export type { HeroCrop, HomeHero, HomepageEditor, PageEditor, PageSearch, PageSummary, ProductChoice, HeroDestination, HomeSection, HomeRow, HomeReviews, HomeReview, HomeLibrary, HomeBook, WrittenSection, Bilingual } from '../../../../server/lib/homepage'
export { houseHero, houseFilm, originalSections, sectionLimit, questionLimit, rowLimit, houseScent, pageTooLarge, fillSections, sectionBooks, pageImage, matchesChoice } from '../../../../server/lib/homepage'

// A Sale row names the size its price belongs to.
export type HomeProduct = Product & { variant_id?: number | null; variant_name_ar?: string | null; variant_name_en?: string | null }
export type HomeViewSection = HomeView<HomeProduct>
export type HomepageItems = HomeItems<HomeProduct>

// A tab opened before library sections existed cannot show them, so the server sends them only when asked.
// It refuses to open a page that has one in an editor that does not ask.
const shows = { headers: { 'X-Page-Sections': 'library' } }

export async function getHome(signal?: AbortSignal) {
  const { data, search }: ApiResponse<HomeViewSection[]> & { search?: PageSearch } = await request<HomeViewSection[]>('/homepage', shows, signal)
  return { sections: data ?? originalSections(), search }
}

export function getCampaignPage(slug: string, signal: AbortSignal) {
  return fetchApi<CampaignPage<HomeProduct>>(`/pages/${encodeURIComponent(slug)}`, shows, signal)
}

// Without a slug, these calls are for the homepage.
const address = (slug?: string) => slug ? `/admin/pages/${encodeURIComponent(slug)}` : '/admin/homepage'
const post = (body: object): RequestInit => ({ method: 'POST', body: JSON.stringify(body) })

export function getPages(signal?: AbortSignal) {
  return fetchApi<PageSummary[]>('/admin/pages', undefined, signal)
}

export function createPage(slug: string, search: PageSearch) {
  return fetchApi<PageEditor>('/admin/pages', post({ slug, search }))
}

export function savePageSearch({ slug, revision }: PageSummary, search: PageSearch) {
  return fetchApi<PageEditor>(`${address(slug)}/search`, post({ revision, search }))
}

export function unpublishPage({ slug, revision }: PageSummary) {
  return fetchApi<PageEditor>(`${address(slug)}/unpublish`, post({ revision }))
}

export function getPageEditor(slug?: string, signal?: AbortSignal) {
  return fetchApi<PageEditor>(address(slug), shows, signal)
}

export function updatePage(action: 'draft' | 'publish' | 'restore' | 'discard', revision: number, sections?: HomeSection[], slug?: string) {
  return fetchApi<PageEditor>(`${address(slug)}/${action}`, post({ revision, sections }))
}

export function staleProductSection(error: unknown) {
  const data = error instanceof HttpError && error.status === 409 ? error.data : null
  if (data && typeof data === 'object' && 'productSection' in data && typeof data.productSection === 'number') return data.productSection
}

export function createPagePreview(revision: number, slug?: string) {
  return fetchApi<{ token: string }>(`${address(slug)}/preview`, post({ revision }))
}

export function readPagePreview(token: string, signal: AbortSignal, slug?: string) {
  return fetchApi<HomeViewSection[]>(`${address(slug)}/preview/read`, post({ token }), signal)
}

export function getHomepageItems(rows: RowSource[], signal: AbortSignal) {
  return fetchApi<HomepageItems>('/admin/homepage/items', { method: 'POST', body: JSON.stringify({ rows }) }, signal)
}

// A public address, so opening the editor leaves the admin request limit for saves.
export function getProductChoices(signal: AbortSignal) {
  return fetchApi<ProductChoice[]>('/products/all/choices', { cache: 'no-cache' }, signal)
}

export function uploadHomepageMedia(file: File) {
  const form = new FormData()
  form.append('file', file)
  return fetchApi<HeroCrop>('/admin/homepage/upload', { method: 'POST', body: form })
}
