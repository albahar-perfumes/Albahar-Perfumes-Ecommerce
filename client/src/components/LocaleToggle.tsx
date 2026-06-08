import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'
import { useLocale } from '../contexts/LocaleContext'

export function LocaleToggle() {
  useLingui()
  const { locale, setLocale } = useLocale()

  return (
    <button
      type="button"
      onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')}
      className="text-sm px-2 py-1 rounded border border-border hover:bg-surface transition-colors duration-200 flex items-center gap-1"
      aria-label={locale === 'ar' ? i18n.t('Switch to English') : i18n.t('Switch to Arabic')}
    >
      <span className={locale === 'ar' ? 'font-semibold' : 'text-ink-dim'}>AR</span>
      <span className="text-ink-dim">|</span>
      <span className={locale === 'en' ? 'font-semibold' : 'text-ink-dim'}>EN</span>
    </button>
  )
}
