import { useLingui } from '@lingui/react'
import { useLocale } from '../contexts/LocaleContext'

export function LocaleToggle({ compact = false }: { compact?: boolean }) {
  const { i18n } = useLingui()
  const { locale, setLocale } = useLocale()

  return (
    <button
      type="button"
      onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')}
      className="shop-language"
      aria-label={compact ? undefined : locale === 'ar' ? i18n.t('Switch to English') : i18n.t('Switch to Arabic')}
    >
      <span lang={locale === 'ar' ? 'en' : 'ar'}>{i18n.t('العربية')}</span>
    </button>
  )
}
