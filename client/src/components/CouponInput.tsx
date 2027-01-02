import { i18n } from '@lingui/core'
import { Input } from './Input'
import { ShopIcon } from './shop/ShopIcon'

interface CouponInputProps {
  coupon: string
  onCouponChange: (v: string) => void
  onApply?: () => void
  couponError: string
  couponApplied: string
}

export function CouponInput({ coupon, onCouponChange, onApply, couponError, couponApplied }: CouponInputProps) {
  return (
    <>
      <details className="order-details">
        <summary>{i18n.t('Discount code')}<ShopIcon name="down" /></summary>
        <div className="flex flex-wrap gap-2 pb-3">
          <Input aria-label={i18n.t('Discount code')} value={coupon} onChange={e => onCouponChange(e.target.value)}
            placeholder={i18n.t('Discount code')} className="min-w-0 flex-[1_1_7rem]" />
          <button type="button" disabled={!onApply} onClick={onApply} className="min-h-11 border border-primary text-primary px-4 hover:bg-primary-dim/20">
            {i18n.t('Apply')}
          </button>
        </div>
      </details>
      {couponApplied && <p role="status" className="text-primary-text text-sm mb-4">{i18n.t('Discount code applied')}: <bdi>{couponApplied}</bdi></p>}
      {couponError && <p role="alert" className="text-destructive text-sm mb-4">{couponError}</p>}
    </>
  )
}
