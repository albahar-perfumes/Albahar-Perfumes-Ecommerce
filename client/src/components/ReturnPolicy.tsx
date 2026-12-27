import { useLingui } from '@lingui/react'
import { useSettings } from '../contexts/SettingsContext'

export function ReturnPolicy() {
  const { i18n } = useLingui()
  const { settings } = useSettings()
  return settings ? i18n.t('Return sealed products in their original condition within {days} days of delivery. At the branch, we refund you using your original payment method unless you agree to another one.', { days: settings.returnDays }) : i18n.t('Contact us about returns.')
}
