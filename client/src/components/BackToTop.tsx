import { useState, useEffect } from 'react'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'
import { StoreIcon } from './StoreIcon'

export function BackToTop() {
  useLingui()
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    function onScroll() {
      setVisible(window.scrollY > window.innerHeight)
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  if (!visible) return null

  return (
    <button
      type="button"
      onClick={() => {
        document.getElementById('store-menu')?.focus({ preventScroll: true })
        window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
      }}
      aria-label={i18n.t('Back to top')}
      className="store-float fixed start-4 md:bottom-6 md:start-6 z-40 bg-surface border border-border text-ink hover:text-primary w-11 h-11 flex items-center justify-center transition-colors duration-150"
    >
      <StoreIcon name="up" />
    </button>
  )
}
