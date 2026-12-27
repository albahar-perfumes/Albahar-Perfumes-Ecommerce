import { useLingui } from '@lingui/react'

export function Money({ amount }: { amount: number }) {
  const { i18n } = useLingui()
  return <span className="whitespace-nowrap tabular-nums"><bdi>{amount.toFixed(3)}</bdi> {i18n.t('KWD')}</span>
}
