import { useRef, useState } from 'react'
import { useLingui } from '@lingui/react'
import { fetchApi, fetchPdf } from '../lib/api/core'
import { Button } from './Button'

export function InvoiceButtons({ id, admin = false, sig }: { id: number; admin?: boolean; sig?: string }) {
  const { i18n } = useLingui()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const controls = useRef<HTMLDivElement>(null)

  async function open(action: 'download' | 'share') {
    if (busy) return
    setBusy(true)
    setFailed(false)
    try {
      let path = `${admin ? '/admin' : ''}/orders/${id}/invoice?lang=${i18n.locale}`
      if (sig) {
        const query = new URLSearchParams({ sig, lang: i18n.locale })
        const link = await fetchApi<{ url: string }>(`/orders/${id}/invoice-link?${query}`)
        if (!controls.current) return
        path = `/orders/${id}/guest-invoice${new URL(link.url).search}`
      }
      const blob = await fetchPdf(path)
      if (!controls.current) return
      const name = `ALB-${id}.pdf`
      if (action === 'share' && navigator.canShare && navigator.share) {
        const files = [new File([blob], name, { type: 'application/pdf' })]
        try {
          if (navigator.canShare({ files })) return await navigator.share({ files })
        } catch (error) {
          if (error instanceof DOMException && error.name === 'AbortError') return
          if (!controls.current) return
        }
      }
      const link = document.createElement('a')
      link.download = name
      link.href = URL.createObjectURL(blob)
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 60000)
    } catch { setFailed(true) }
    finally { setBusy(false) }
  }

  return <div ref={controls} className="inline-flex flex-wrap gap-x-5 text-sm text-primary-text [&_button]:min-h-11 [&_button]:underline [&_button]:underline-offset-4 aria-busy:opacity-60" aria-busy={busy}>
    <Button type="button" variant="ghost" aria-disabled={busy} onClick={() => open('download')}>{i18n.t('Download invoice')}</Button>
    {!admin && <Button type="button" variant="ghost" aria-disabled={busy} onClick={() => open('share')}>{i18n.t('Share invoice')}</Button>}
    {failed && <p role="alert" className="text-destructive basis-full">{i18n.t('Could not open the invoice. Try again or contact the store.')}</p>}
  </div>
}
