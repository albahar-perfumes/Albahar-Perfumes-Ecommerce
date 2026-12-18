import { i18n } from '@lingui/core'
import { formatKWD } from '../lib/pricing'

interface OrderSummaryProps {
  subtotal: number
  discount: number
  effectiveFee: number
  feeIsFallback: boolean
  feeLoading: boolean
  grandTotal: number
  addressSelected: boolean
}

export function OrderSummary({ subtotal, discount, effectiveFee, feeIsFallback, feeLoading, grandTotal, addressSelected }: OrderSummaryProps) {
  return (
    <div className="space-y-2 mb-6">
      <div className="flex justify-between">
        <span>{i18n.t('Subtotal')}</span>
        <span>{formatKWD(subtotal)}</span>
      </div>
      {discount > 0 && (
        <div className="flex justify-between text-success">
          <span>{i18n.t('Discount')}</span>
          <span>-{formatKWD(discount)}</span>
        </div>
      )}
      {addressSelected && (
        <div className="flex flex-wrap justify-between gap-x-2 [overflow-wrap:anywhere]">
          <span>{i18n.t('Delivery')}</span>
          <span>{feeLoading ? <span className="text-ink-dim">{i18n.t('Calculating...')}</span> : <>{formatKWD(effectiveFee)}{feeIsFallback && <span className="text-xs text-ink-dim ml-1">({i18n.t('estimated')})</span>}</>}</span>
        </div>
      )}
      <div className="flex justify-between font-bold text-lg border-t border-border pt-2">
        <span>{i18n.t('Total')}</span>
        <span>{formatKWD(grandTotal)}</span>
      </div>
    </div>
  )
}
