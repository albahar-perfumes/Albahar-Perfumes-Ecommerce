// Product prices and translated buttons can wrap onto multiple lines.
export function measurePurchaseBar(node: HTMLDivElement | null) {
  if (!node) return
  const style = document.documentElement.style
  const measure = () => {
    const fixed = getComputedStyle(node).position === 'fixed'
    style.setProperty('--purchase-height', `${fixed ? node.offsetHeight : 0}px`)
  }
  const observer = new ResizeObserver(measure)
  observer.observe(node)
  measure()
  return () => {
    observer.disconnect()
    style.removeProperty('--purchase-height')
  }
}
