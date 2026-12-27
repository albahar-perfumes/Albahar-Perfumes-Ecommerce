/** A ref for a message that replaces the control staff just used. */
export function focusOnMount(element: HTMLElement | null) {
  element?.focus({ preventScroll: true })
  element?.scrollIntoView({ block: 'center', behavior: 'instant' })
}

/** A ref for a message that can replace the control staff just used. */
export function focusIfLost(element: HTMLElement | null) {
  if (document.activeElement === document.body) focusOnMount(element)
  else keepPlace(element)
}

/** Call when a write starts. The result says whether staff have typed or moved to another control since. */
export function watchFocus() {
  let used: Element | null | undefined, typed = false
  const type = () => { typed = true }
  document.addEventListener('input', type, { once: true })
  // A closing dialog returns focus after the write starts.
  requestAnimationFrame(() => { used = document.activeElement })
  return () => {
    document.removeEventListener('input', type)
    const active = document.activeElement
    return active !== document.body && (typed || (!!used && active !== used))
  }
}

/** A ref for a message that arrives while staff use another control. It can push that control down, so keep the control on screen. */
export function keepPlace(element: HTMLElement | null) {
  const active = document.activeElement
  if (element && active && element.compareDocumentPosition(active) & Node.DOCUMENT_POSITION_FOLLOWING) active.scrollIntoView({ block: 'nearest', behavior: 'instant' })
}

/** A ref for a message about a control that can still be there. Focus moves only if the control is gone. */
export function showMessage(element: HTMLElement | null) {
  if (document.activeElement === document.body) element?.focus({ preventScroll: true })
  element?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
}
