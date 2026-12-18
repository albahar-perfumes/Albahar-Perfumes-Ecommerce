import { i18n } from '@lingui/core'

interface CouponInputProps {
  coupon: string
  onCouponChange: (v: string) => void
  onApply: () => void
  couponError: string
  couponApplied: string
}

export function CouponInput({ coupon, onCouponChange, onApply, couponError, couponApplied }: CouponInputProps) {
  return (
    <>
      <div className="flex gap-2 mb-6">
        <input
          type="text"
          value={coupon}
          onChange={(e) => onCouponChange(e.target.value)}
          placeholder={i18n.t('Discount code')}
          className="w-full border border-border rounded-sm px-[14px] py-[10px] bg-bg text-ink focus:outline-none focus:border-primary"
        />
        <button
          type="button"
          onClick={onApply}
          className="border border-solid border-primary text-primary px-8 py-[14px] rounded-md hover:bg-primary-dim/20 transition-colors duration-200"
        >
          {i18n.t('Apply')}
        </button>
      </div>
      {couponApplied && <p role="status" className="text-primary-text text-sm mb-4">{i18n.t('Discount code applied')}: <bdi>{couponApplied}</bdi></p>}
      {couponError && <p role="alert" className="text-destructive text-sm mb-4">{couponError}</p>}
    </>
  )
}
