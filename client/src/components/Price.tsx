import { displayPrices } from '../lib/pricing'
import type { useCartPrices } from '../hooks/useCartPrices'
import { useLingui } from '@lingui/react'
import type { Ref } from 'react'

export function CartPriceNotice({ notice, failed, retryPrices, ref }: ReturnType<typeof useCartPrices> & { ref?: Ref<HTMLParagraphElement> }) {
  const { i18n } = useLingui()
  if (!notice) return null
  return <p role="status" ref={ref} tabIndex={ref ? -1 : undefined} className="mb-4 text-primary-text">{notice} {failed &&
    <button className="min-h-11 min-w-11 underline" onClick={retryPrices}>{i18n.t('Retry')}</button>}</p>
}

export function Price({ item, quantity }: { item: { price: number | null; list_price?: number | null }; quantity?: number }) {
  const { i18n } = useLingui()
  if (item.price === null) return null
  const { original, current } = displayPrices({ price: item.price, list_price: item.list_price }, quantity)
  return <span className="inline-flex flex-wrap items-baseline gap-x-2">
    {original && <>
      <span className="sr-only">{i18n.t('Original price')} </span>
      <del dir="ltr" className="text-ink-muted font-normal text-sm">{original}</del>
      <span className="sr-only">{i18n.t('Sale price')} </span>
    </>}
    <bdi dir="ltr">{current}</bdi>
  </span>
}
