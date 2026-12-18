import { useState, useEffect } from 'react'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'

export function BackToTop() {
  useLingui()
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    function onScroll() {
      setVisible(window.scrollY > window.innerHeight)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  if (!visible) return null

  return (
    <button
      type="button"
      onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
      aria-label={i18n.t('Back to top')}
      className="store-float fixed left-6 md:bottom-6 md:left-20 z-40 bg-surface border border-border text-ink-dim hover:text-ink w-10 h-10 rounded-full flex items-center justify-center shadow-md hover:shadow-lg transition-colors duration-200"
    >
      <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="18 15 12 9 6 15" />
      </svg>
    </button>
  )
}
