import { useLingui } from '@lingui/react'
import type { ReactNode } from 'react'
import { measurePurchaseBar } from '../lib/purchaseBar'
import { formatKWD } from '../lib/pricing'

interface OrderSummaryProps {
  subtotal: number
  discount: number
  effectiveFee: number
  feeIsFallback: boolean
  feeLoading: boolean
  addressSelected: boolean
}

export function OrderSummary({ subtotal, discount, effectiveFee, feeIsFallback, feeLoading, addressSelected }: OrderSummaryProps) {
  const { i18n } = useLingui()
  return (
    <div className="order-breakdown">
      <div>
        <span>{i18n.t('Subtotal')}</span>
        <bdi dir="ltr">{formatKWD(subtotal)}</bdi>
      </div>
      {discount > 0 && (
        <div>
          <span>{i18n.t('Discount')}</span>
          <bdi dir="ltr">-{formatKWD(discount)}</bdi>
        </div>
      )}
      {addressSelected && (
        <div>
          <span>{i18n.t('Delivery')}</span>
          <span>{feeLoading ? i18n.t('Calculating...') : <><bdi dir="ltr">{formatKWD(effectiveFee)}</bdi>{feeIsFallback && <small> ({i18n.t('estimated')})</small>}</>}</span>
        </div>
      )}
    </div>
  )
}

export function OrderAction({ total, children }: { total: number; children: ReactNode }) {
  const { i18n } = useLingui()
  return <div ref={measurePurchaseBar} className="order-action mobile-purchase">
    <div role="status" aria-label={i18n.t('Total')}><span>{i18n.t('Total')}</span><bdi dir="ltr">{formatKWD(total)}</bdi></div>
    {children}
  </div>
}
