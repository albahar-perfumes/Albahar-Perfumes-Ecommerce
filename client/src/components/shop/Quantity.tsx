import { useLingui } from '@lingui/react'
import { ShopIcon } from './ShopIcon'

interface QuantityProps {
  label: string
  value: number
  max?: number
  onChange: (value: number) => void
}

export function Quantity({ label, value, max, onChange }: QuantityProps) {
  const { i18n } = useLingui()
  return <div className="g1-quantity" role="group" aria-label={i18n.t('Quantity {line}', { line: label })}>
    <button type="button" disabled={value <= 1} onClick={() => onChange(value - 1)} aria-label={`${i18n.t('Decrease quantity')}: ${label}`}>
      <ShopIcon name="minus" />
    </button>
    <output>{value.toLocaleString(i18n.locale)}</output>
    <button type="button" disabled={!value || max != null && value >= max} onClick={() => onChange(value + 1)} aria-label={`${i18n.t('Increase quantity')}: ${label}`}>
      <ShopIcon name="plus" />
    </button>
  </div>
}
