import { useState } from 'react'
import { useLingui } from '@lingui/react'
import { fetchApi } from '../../lib/api/core'
import { InvoiceButtons } from '../../components/InvoiceButtons'
import { Button } from '../../components/Button'

export function InvoiceActions({ id, hasPhone, reload }: { id: number; hasPhone: boolean; reload: () => void }) {
  const { i18n } = useLingui()
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  async function send(channel: 'email' | 'whatsapp') {
    // Reserve a tab during the click so mobile browsers allow the handoff.
    const draft = channel === 'whatsapp' ? window.open('about:blank', '_blank') : null
    if (draft) draft.opener = null
    setBusy(true)
    setError('')
    try {
      const path = `/admin/orders/${id}/invoice-${channel}`
      if (channel === 'email') {
        await fetchApi(path, { method: 'POST' })
      } else {
        const { url, phone, locale } = await fetchApi<{ url: string; phone: string; locale: string }>(path, { method: 'POST' })
        const message = locale === 'ar' ? `فاتورة البحر للعطور ALB-${id}` : `Your Al Bahar Perfumes invoice ALB-${id}`
        const chat = `https://wa.me/${phone}?text=${encodeURIComponent(`${message}\n${url}`)}`
        if (draft && !draft.closed) draft.location.replace(chat)
        else window.location.assign(chat)
      }
      reload()
    } catch {
      draft?.close()
      setError(channel === 'email' ? i18n.t('Could not confirm the email. Check order history before retrying.')
        : i18n.t('Could not open WhatsApp. Check the phone number and try again.'))
    } finally { setBusy(false) }
  }

  async function createLink() {
    setBusy(true)
    setCopied(false)
    setUrl('')
    setError('')
    try {
      const link = await fetchApi<{ url: string }>(`/admin/orders/${id}/invoice-link`, { method: 'POST' })
      setUrl(link.url)
      try { await navigator.clipboard.writeText(link.url); setCopied(true) }
      catch { /* The read-only field also allows manual copying. */ }
    } catch { setError(i18n.t('Could not create the invoice link. Try again.')) }
    finally { setBusy(false) }
  }

  return <section className="border-t border-border pt-3 text-sm">
    <h3 className="font-semibold">{i18n.t('Invoice')}</h3>
    <div className="flex flex-wrap items-center gap-x-5 text-primary-text [&_button]:min-h-11 [&_button]:underline [&_button]:underline-offset-4">
      <InvoiceButtons id={id} admin />
      <Button variant="ghost" disabled={busy} onClick={createLink}>{i18n.t('Copy new link')}</Button>
      {hasPhone && <Button variant="ghost" disabled={busy} onClick={() => send('whatsapp')}>{i18n.t('Send on WhatsApp')}</Button>}
      <Button variant="ghost" disabled={busy} onClick={() => send('email')}>{i18n.t('Send by email')}</Button>
    </div>
    {url && <label className="block">{i18n.t('Private invoice link')}
      <input readOnly value={url} dir="ltr" onFocus={e => e.target.select()} className="block w-full min-h-11 p-2 border border-border rounded-sm" />
    </label>}
    {copied && <p role="status">{i18n.t('Link copied!')}</p>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
  </section>
}
