import type { MouseEvent } from 'react'

// ScrollRestoration handles the viewport. Restore the actual shop control on
// that history entry when a keyboard shopper returns to the catalogue or cart.
const origins = new Map<string, { control: string }>()
let returnedTo: string | undefined

export function rememberShopLink(event: MouseEvent<HTMLAnchorElement>, key: string, control: string) {
  if (event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  if (origins.size >= 30) origins.delete(origins.keys().next().value!)
  origins.set(key, { control })
}

export function restoreShopFocus(node: HTMLAnchorElement | null, key: string, control: string, reveal = false) {
  if (node && origins.get(key)?.control === control) {
    origins.delete(key)
    returnedTo = key
    node.focus({ preventScroll: !reveal })
    if (reveal) followOnHomepage(node)
  }
}

/** Whether Back returned the shopper to a control on this history entry, or the shopper moved on first. */
export function returnedToControl(key: string) { return returnedTo === key }

// Screen readers can press a control with a click alone.
const actions = ['wheel', 'touchstart', 'pointerdown', 'keydown', 'click']

/** Calls back when the shopper scrolls, taps or types. */
export function onShopperAction(act: () => void) {
  const ac = new AbortController()
  for (const action of actions) window.addEventListener(action, act, { passive: true, signal: ac.signal })
  // A tap on the iPhone status bar only scrolls. Late blocks scroll the page too, but they also change its height.
  let height: number
  let y: number
  const observer = new ResizeObserver(() => { height = document.body.offsetHeight; y = window.scrollY })
  observer.observe(document.body)
  window.addEventListener('scroll', () => {
    if (document.body.offsetHeight === height && Math.abs(window.scrollY - y) > 1) act()
  }, { passive: true, signal: ac.signal })
  return () => { ac.abort(); observer.disconnect() }
}

// Homepage blocks above a restored control can still load and push it away. Follow it until the shopper acts.
function followOnHomepage(node: Element) {
  const page = node.closest('.home-page')
  if (!page) return
  const observer = new ResizeObserver(() => {
    if (node.isConnected) node.scrollIntoView({ block: 'nearest', behavior: 'instant' })
    else stop()
  })
  const ignore = onShopperAction(() => stop())
  const stop = () => { observer.disconnect(); ignore() }
  observer.observe(page)
}

/** Drops the return to a homepage or campaign link once the shopper moves on, even while the page itself still loads. */
export function watchHomeReturn(key: string) {
  const origin = origins.get(key)
  if (!origin?.control.startsWith('home-')) return
  return onShopperAction(() => {
    // A link opened since then has an origin of its own.
    if (origins.get(key) !== origin) return
    origins.delete(key)
    returnedTo = key
  })
}

export function cancelShopFocus(key: string, prefix: string) {
  if (origins.get(key)?.control.startsWith(prefix)) origins.delete(key)
}

export function productUrl(slug: string, variantId?: number | null) {
  return `/products/${encodeURIComponent(slug)}${variantId ? `?variant=${variantId}` : ''}`
}
