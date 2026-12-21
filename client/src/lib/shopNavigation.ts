import type { MouseEvent } from 'react'

// ScrollRestoration handles the viewport. Restore the actual shop control on
// that history entry when a keyboard shopper returns to the catalogue or cart.
let origin: { key: string; control: string } | undefined

export function rememberShopLink(event: MouseEvent<HTMLAnchorElement>, key: string, control: string) {
  if (event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) origin = { key, control }
}

export function restoreShopFocus(node: HTMLAnchorElement | null, key: string, control: string) {
  if (node && origin?.key === key && origin.control === control) {
    origin = undefined
    node.focus({ preventScroll: true })
  }
}

export function productUrl(slug: string, variantId?: number | null) {
  return `/products/${encodeURIComponent(slug)}${variantId ? `?variant=${variantId}` : ''}`
}
