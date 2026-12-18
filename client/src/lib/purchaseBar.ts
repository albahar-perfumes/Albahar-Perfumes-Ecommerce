// Product prices and translated buttons can wrap onto multiple lines.
export function measurePurchaseBar(node: HTMLDivElement | null) {
  if (!node) return
  const style = document.documentElement.style
  const header = document.querySelector('header')
  const measure = () => {
    // Budget for the strip's maximum 42dvh even while closed so changing the
    // consent choice cannot move the shopping bar into or out of the page.
    const available = window.innerHeight * 0.58 - (header?.offsetHeight ?? 0)
    const height = node.offsetHeight
    node.toggleAttribute('data-in-flow', height + 80 > available)
    const fixed = getComputedStyle(node).position === 'fixed'
    style.setProperty('--purchase-height', `${fixed ? height : 0}px`)
  }
  const observer = new ResizeObserver(measure)
  observer.observe(node)
  if (header) observer.observe(header)
  window.addEventListener('resize', measure)
  measure()
  return () => {
    observer.disconnect()
    window.removeEventListener('resize', measure)
    style.removeProperty('--purchase-height')
  }
}
