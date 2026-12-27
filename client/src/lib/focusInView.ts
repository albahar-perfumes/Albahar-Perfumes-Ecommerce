/** WebKit can focus a control without scrolling to it when the page changes at the same time. */
export function focusInView(target?: HTMLElement | null) {
  target?.focus()
  target?.scrollIntoView({ block: 'center', behavior: 'instant' })
}
