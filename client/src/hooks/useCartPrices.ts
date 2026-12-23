import { useCallback, useEffect, useState } from 'react'
import { useLingui } from '@lingui/react'

export function useCartPrices(refreshPrices: (signal?: AbortSignal) => Promise<boolean>, direct = false) {
  const { i18n } = useLingui()
  const [changed, setChanged] = useState(false)
  const [failed, setFailed] = useState(false)
  const [checked, setChecked] = useState<typeof refreshPrices | null>(null)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    refreshPrices(controller.signal).then(updated => {
      if (controller.signal.aborted) return
      if (updated) setChanged(true)
      setFailed(false)
      setChecked(() => refreshPrices)
    }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [refreshPrices, retry])
  const notice = failed ? direct ? i18n.t('Could not check the price. Try again.') : i18n.t('Could not check prices. Review your cart and try again.')
    : changed ? i18n.t('Prices changed. Review the updated amounts before paying.') : ''
  const retryPrices = useCallback(() => {
    setChecked(null)
    setRetry(n => n + 1)
  }, [])
  return { notice, failed, retryPrices, pending: failed || checked !== refreshPrices }
}
