import type { PolicyEditor, PolicyPage, PolicySlug } from '../../../../server/lib/policies'
import { fetchApi } from './core'
import type { Bilingual } from './homepage'

export function getPolicy(slug: PolicySlug, signal: AbortSignal) {
  return fetchApi<PolicyPage>(`/policies/${slug}`, undefined, signal)
}

export function getPolicies(signal?: AbortSignal) {
  return fetchApi<PolicyEditor[]>('/admin/policies', undefined, signal)
}

export function updatePolicy(slug: PolicySlug, action: 'draft' | 'publish' | 'discard', revision: number, content?: Bilingual) {
  return fetchApi<PolicyEditor>(`/admin/policies/${slug}/${action}`, { method: 'POST', body: JSON.stringify({ revision, content }) })
}
