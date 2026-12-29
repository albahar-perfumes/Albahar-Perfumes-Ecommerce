import { fetchApi, fetchPage } from './core'
import type { Product, Category, Variant } from '../types'

// `params` is either a key/value map or an already-encoded query string.
export async function getProducts(params?: Record<string, string> | string, signal?: AbortSignal) {
  const query = new URLSearchParams(params)
  const limit = Number(query.get('limit') || 20)
  const offset = Number(query.get('offset') || 0)
  const products: Product[] = []
  do {
    if (products.length) {
      query.set('offset', String(offset + products.length))
      query.set('limit', String(limit - products.length))
    }
    const { data, total } = await fetchPage<Product>(`/products?${query}`, signal)
    products.push(...data)
    if (!data.length || offset + products.length >= total) break
  } while (products.length < limit)
  return products
}

export function getFeaturedProducts(signal?: AbortSignal) {
  return fetchApi<Product[]>('/products/featured', undefined, signal)
}

export function getProduct(slug: string | number, signal?: AbortSignal) {
  return fetchApi<Product>(`/products/${slug}`, undefined, signal)
}

/** Adds the related products and reviews, which only the product page shows. */
export function getProductPage(slug: string, signal?: AbortSignal) {
  return fetchApi<Product>(`/products/${slug}?full=1`, undefined, signal)
}

export function getCategories(signal?: AbortSignal, cache?: RequestCache) {
  return fetchApi<Category[]>('/categories', { cache }, signal)
}

export function getProductVariants(slug: string | number, signal?: AbortSignal) {
  return fetchApi<Variant[]>(`/products/${slug}/variants`, undefined, signal)
}
