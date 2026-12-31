import { useEffect, useState } from 'react'
import type { RefObject } from 'react'

/** Follows the page so that the header leaves on the way down and returns on the way up.
 * 'top': in its own place. 'away': above the screen. 'back': over the page. */
export function useMastheadScroll(header: RefObject<HTMLElement | null>) {
  const [place, setPlace] = useState<'top' | 'away' | 'back'>('top')
  useEffect(() => {
    let last = 0
    const follow = () => {
      const element = header.current
      const before = element?.previousElementSibling
      if (!element || !before) return
      // Safari reports positions past both ends while the page bounces.
      const end = document.documentElement.scrollHeight - window.innerHeight
      const y = Math.max(0, Math.min(window.scrollY, end))
      // An announcement above the header sets where it starts.
      const start = before.getBoundingClientRect().bottom + window.scrollY
      if (y <= start) setPlace('top')
      else if (Math.abs(y - last) < 8) return
      else if (y < last) setPlace(now => now === 'away' ? 'back' : now)
      else if (y > start + element.offsetHeight) setPlace('away')
      last = y
    }
    follow()
    window.addEventListener('scroll', follow, { passive: true })
    return () => window.removeEventListener('scroll', follow)
  }, [header])
  return place
}
