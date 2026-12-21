import { useTheme } from '../contexts/ThemeContext'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'

export function ThemeToggle() {
  const { isDark, toggle } = useTheme()
  useLingui()

  return (
    <button
      type="button"
      onClick={toggle}
      className="inline-flex items-center justify-center gap-2 min-w-11 min-h-11 text-ink hover:text-primary-text transition-colors duration-150"
      aria-label={isDark ? i18n.t('Light Mode') : i18n.t('Dark Mode')}
    >
      {isDark ? (
        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="5" />
          <path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
        </svg>
      ) : (
        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
        </svg>
      )}
      {isDark ? i18n.t('Light Mode') : i18n.t('Dark Mode')}
    </button>
  )
}
