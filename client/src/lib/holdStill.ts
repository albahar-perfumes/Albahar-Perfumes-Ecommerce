import { flushSync } from 'react-dom'

/** Makes a change above `below` and scrolls by the same amount before the next paint, so that it stays where the shopper sees it.
 * If it was still below the screen, it stays there. */
export function holdStill(below: Element | null, change: () => void) {
  const top = below?.getBoundingClientRect().top ?? 0
  flushSync(change)
  if (!below) return
  const moved = below.getBoundingClientRect().top - Math.min(top, window.innerHeight)
  // A position that rounds to just inside the screen is still below it.
  if (moved < 0 || (moved && top < window.innerHeight - 1)) window.scrollBy({ top: moved, behavior: 'instant' })
}
