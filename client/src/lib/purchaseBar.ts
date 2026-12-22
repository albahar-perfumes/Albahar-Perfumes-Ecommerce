// Product prices and translated buttons can wrap onto multiple lines.
export function measurePurchaseBar(node: HTMLDivElement | null) {
  if (!node) return
  const style = document.documentElement.style
  let header: HTMLElement | null = null
  const measure = () => {
    // Navigation replaces the header even when a size change keeps this bar mounted.
    const current = document.querySelector('header')
    if (current !== header) {
      if (header) observer.unobserve(header)
      header = current
      if (header) observer.observe(header)
    }
    // Budget for the strip's maximum 42dvh even while closed so changing the
    // consent choice cannot move the shopping bar into or out of the page.
    const available = window.innerHeight * 0.58 - (header?.offsetHeight ?? 0)
    const height = node.offsetHeight
    node.toggleAttribute('data-in-flow', height + 80 > available)
    const fixed = getComputedStyle(node).position === 'fixed'
    style.setProperty('--purchase-height', `${fixed ? height : 0}px`)
  }
  // Switching a bar between fixed and in-flow can resize the observed element.
  // Apply that change on the next frame, outside ResizeObserver delivery.
  let frame = 0
  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(measure)
  })
  observer.observe(node)
  window.addEventListener('resize', measure)
  measure()
  return () => {
    observer.disconnect()
    cancelAnimationFrame(frame)
    window.removeEventListener('resize', measure)
    style.removeProperty('--purchase-height')
  }
}
