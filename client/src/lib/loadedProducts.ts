import type { StoreSettings } from '../contexts/SettingsContext'
import type { Category, Product, Variant } from './types'

type LoadedProduct = { product: Product; variants: Variant[]; related: Product[] }

// The server's embedProduct adds this to product pages. React replaces the element on the first render.
const json = document.getElementById('served-product')?.textContent
export const served = json
  ? JSON.parse(json) as LoadedProduct & { slug: string; categories: Category[]; settings: StoreSettings }
  : undefined

// The browser can also take the page from its cache, on Back or after restoring a tab. Its stock and prices may be old then.
// A browser that does not report the size counts as cached.
const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
export const servedNow = !!served && !!navigation && navigation.type !== 'back_forward' && navigation.transferSize > 0

/** Products shown since the document opened, by the slug in the address. Showing one again at its full
 * height in the first render lets the router restore the scroll position. */
export const loadedProducts = new Map<string, LoadedProduct>()
if (served) loadedProducts.set(served.slug, served)
