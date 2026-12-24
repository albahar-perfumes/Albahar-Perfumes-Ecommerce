import type { MouseEvent } from 'react'

// ScrollRestoration handles the viewport. Restore the actual shop control on
// that history entry when a keyboard shopper returns to the catalogue or cart.
const origins = new Map<string, string>()
let returnedTo: string | undefined

export function rememberShopLink(event: MouseEvent<HTMLAnchorElement>, key: string, control: string) {
  if (event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  if (origins.size >= 30) origins.delete(origins.keys().next().value!)
  origins.set(key, control)
}

export function restoreShopFocus(node: HTMLAnchorElement | null, key: string, control: string, reveal = false) {
  if (node && origins.get(key) === control) {
    origins.delete(key)
    returnedTo = key
    node.focus({ preventScroll: !reveal })
  }
}

/** Whether Back already returned the shopper to a control on this history entry. */
export function returnedToControl(key: string) { return returnedTo === key }

export function cancelShopFocus(key: string, prefix: string) {
  if (origins.get(key)?.startsWith(prefix)) origins.delete(key)
}

export function productUrl(slug: string, variantId?: number | null) {
  return `/products/${encodeURIComponent(slug)}${variantId ? `?variant=${variantId}` : ''}`
}
