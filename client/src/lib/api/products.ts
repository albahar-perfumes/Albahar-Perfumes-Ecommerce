import { fetchApi } from './core'
import type { Product, Category, Variant } from '../types'

// `params` is either a key/value map or an already-encoded query string.
export function getProducts(params?: Record<string, string> | string, signal?: AbortSignal) {
  const qs = params ? '?' + new URLSearchParams(params) : ''
  return fetchApi<Product[]>(`/products${qs}`, undefined, signal)
}

export function getFeaturedProducts(signal?: AbortSignal) {
  return fetchApi<Product[]>('/products/featured', undefined, signal)
}

export function getProduct(slug: string | number, signal?: AbortSignal) {
  return fetchApi<Product>(`/products/${slug}`, undefined, signal)
}

export function getCategories(signal?: AbortSignal) {
  return fetchApi<Category[]>('/categories', undefined, signal)
}

export function getProductVariants(slug: string | number, signal?: AbortSignal) {
  return fetchApi<Variant[]>(`/products/${slug}/variants`, undefined, signal)
}
