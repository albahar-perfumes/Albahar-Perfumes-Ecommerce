import { fetchApi } from './core'
import type { BlogPost } from '../types'

export function getBlogPosts(signal?: AbortSignal) {
  return fetchApi<BlogPost[]>('/blog', undefined, signal)
}

export function getBlogPost(slug: string, signal?: AbortSignal) {
  return fetchApi<BlogPost>(`/blog/${slug}`, undefined, signal)
}
