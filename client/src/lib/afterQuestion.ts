/** Runs `action` now, or once the open confirmation closes, because nothing behind that can take the focus. Returns a cleanup for an effect. */
export function afterQuestion(action: () => void) {
  const question = document.querySelector('dialog[data-question][open]')
  if (!question) return action()
  function closed() {
    // The answered button can keep the focus until the page is drawn again. It must not look like a control that staff moved to.
    const active = document.activeElement
    if (active instanceof HTMLElement && question?.contains(active)) active.blur()
    action()
  }
  question.addEventListener('close', closed, { once: true })
  return () => question.removeEventListener('close', closed)
}
