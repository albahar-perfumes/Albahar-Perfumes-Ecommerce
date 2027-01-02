import { useCallback, useEffect, useState } from 'react'
import { useLingui } from '@lingui/react'
import { useCart } from '../contexts/CartContext'
import { HttpError } from '../lib/api/core'
import { cartSnapshot } from '../lib/pricing'

function unavailableIndex(error: unknown) {
  if (!(error instanceof HttpError) || error.status !== 400 || error.message !== 'CART_UNAVAILABLE') return
  const data = error.data
  if (data && typeof data === 'object' && 'line_index' in data && typeof data.line_index === 'number') return data.line_index
}

export function useCartPrices(refreshPrices: (signal?: AbortSignal) => Promise<boolean>, direct = false) {
  const { i18n } = useLingui()
  const { items } = useCart()
  const [changed, setChanged] = useState(false)
  const [failure, setFailure] = useState<{ request: typeof refreshPrices; index?: number } | null>(null)
  const snapshot = direct ? null : cartSnapshot(items)
  const [checked, setChecked] = useState<{ request: typeof refreshPrices; snapshot: string | null; retry: number }>()
  const [retry, setRetry] = useState(0)
  const rejectPrices = useCallback((error: unknown) => {
    setFailure({ request: refreshPrices, index: unavailableIndex(error) })
  }, [refreshPrices])
  useEffect(() => {
    const controller = new AbortController()
    refreshPrices(controller.signal).then(updated => {
      if (controller.signal.aborted) return
      if (updated) setChanged(true)
      setFailure(null)
      setChecked({ request: refreshPrices, snapshot, retry })
    }).catch(error => {
      if (!controller.signal.aborted) rejectPrices(error)
    })
    return () => controller.abort()
  }, [refreshPrices, retry, snapshot, rejectPrices])
  const failed = failure?.request === refreshPrices
  const pending = failed || checked?.request !== refreshPrices || checked.retry !== retry
  // Refreshing stock triggers another quote for the same cart. Keep the first result until the shopper edits it.
  const shortage = direct || checked?.snapshot !== snapshot ? undefined : items.find(({ product, variant, quantity }) => {
    const stock = variant ? variant.stock : product.available_quantity
    return stock != null && quantity > stock
  })
  const rejected = failed && !direct && failure.index !== undefined ? items[failure.index] : undefined
  const unavailable = rejected ?? shortage
  let notice = changed ? i18n.t('Your cart changed. Review products, sizes and prices before paying.') : ''
  if (unavailable) {
    const { product, variant } = unavailable
    const field = i18n.locale === 'ar' ? 'name_ar' : 'name_en'
    const item = [product[field], variant?.[field] ?? product.volume].filter(Boolean).join(' · ')
    const stock = variant ? variant.stock : product.available_quantity
    notice = !rejected && stock
      ? i18n.t('{item}: {count} available. Reduce the quantity in your cart to continue.', { item, count: stock.toLocaleString(i18n.locale) })
      : i18n.t('{item} is unavailable. Remove it from your cart to continue.', { item })
  } else if (failed) {
    notice = direct ? i18n.t('Could not check the price. Try again.') : i18n.t('Could not check prices. Review your cart and try again.')
  }
  const retryPrices = useCallback(() => setRetry(n => n + 1), [])
  return { notice, failed, rejectPrices, retryPrices, pending, shortage }
}
