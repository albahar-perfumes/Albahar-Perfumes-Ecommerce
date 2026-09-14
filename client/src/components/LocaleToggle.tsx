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
      className="text-sm px-2 rounded border border-border hover:bg-surface transition-colors duration-200 flex items-center gap-1 min-w-[64px] min-h-[40px] justify-center active:scale-[0.98] transition-transform duration-150"
      aria-label={locale === 'ar' ? i18n.t('Switch to English') : i18n.t('Switch to Arabic')}
    >
      <span className={`transition-colors duration-200 ${locale === 'ar' ? 'text-ink font-semibold' : 'text-ink-dim/50 font-normal text-xs'}`}>AR</span>
      <span className="text-ink-dim">|</span>
      <span className={`transition-colors duration-200 ${locale === 'en' ? 'text-ink font-semibold' : 'text-ink-dim/50 font-normal text-xs'}`}>EN</span>
    </button>
  )
}
