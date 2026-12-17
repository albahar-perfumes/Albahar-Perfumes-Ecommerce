import { i18n } from '@lingui/core'
import { useLingui } from '@lingui/react'
import { useSettings } from '../contexts/SettingsContext'

export function ReturnPolicy() {
  useLingui()
  const { settings } = useSettings()
  return settings ? i18n.t('Return sealed products in their original condition within {days} days of delivery. Refunds are available at the store.', { days: settings.returnDays }) : i18n.t('Contact us about returns.')
}
