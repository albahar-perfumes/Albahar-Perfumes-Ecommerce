import { useLingui } from '@lingui/react'
import { useLocale } from '../contexts/LocaleContext'

export function LocaleToggle({ compact = false, onSwitch }: { compact?: boolean; onSwitch?: (locale: 'ar' | 'en') => void }) {
  const { i18n } = useLingui()
  const { locale, setLocale } = useLocale()
  const other = locale === 'ar' ? 'en' : 'ar'
  const label = i18n.t('العربية')
  const action = locale === 'ar' ? i18n.t('Switch to English') : i18n.t('Switch to Arabic')

  return (
    <button
      type="button"
      onClick={() => { onSwitch?.(other); setLocale(other) }}
      className="shop-language"
      aria-label={compact ? undefined : `${label}, ${action}`}
    >
      <span lang={other}>{label}</span>
    </button>
  )
}
