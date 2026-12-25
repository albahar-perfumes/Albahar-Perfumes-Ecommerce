import { useEffect, useRef, useState } from 'react'
import { useLingui } from '@lingui/react'
import { fetchApi } from '../../lib/api/core'
import { InvoiceButtons } from '../../components/InvoiceButtons'
import { Button } from '../../components/Button'

export function InvoiceActions({ id, hasPhone, refresh }: { id: number; hasPhone: boolean; refresh: () => void }) {
  const { i18n } = useLingui()
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const controls = useRef<HTMLElement>(null)
  const [manualChat, setManualChat] = useState('')
  const pendingDraft = useRef<AbortController | null>(null)
  useEffect(() => () => { pendingDraft.current?.abort() }, [])

  async function send(channel: 'email' | 'whatsapp') {
    if (busy) return
    // Reserve a tab during the click so mobile browsers allow the handoff.
    const draft = channel === 'whatsapp' ? window.open('about:blank', '_blank') : null
    if (draft) draft.opener = null
    const handoff = new AbortController()
    if (channel === 'whatsapp') {
      pendingDraft.current = handoff
      const cancel = () => handoff.abort()
      const route = (url: URL | Location) => url.origin + url.pathname + url.search
      const orders = route(window.location)
      const options = { capture: true, signal: handoff.signal }
      // Router transitions can commit after the invoice response arrives.
      window.addEventListener('click', event => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
        const link = event.target instanceof Element && event.target.closest('a[href]')
        if (link instanceof HTMLAnchorElement && link.target !== '_blank' && route(new URL(link.href)) !== orders) cancel()
      }, options)
      const left = () => { if (route(window.location) !== orders) cancel() }
      window.addEventListener('popstate', left, options)
      window.addEventListener('back-during-refresh', left, options)
      window.addEventListener('pagehide', cancel, options)
      handoff.signal.addEventListener('abort', () => { if (pendingDraft.current === handoff) draft?.close() })
      setManualChat('')
    }
    setBusy(true)
    setError('')
    try {
      const path = `/admin/orders/${id}/invoice-${channel}`
      if (channel === 'email') {
        await fetchApi(path, { method: 'POST' })
      } else {
        const { url, phone, subject } = await fetchApi<{ url: string; phone: string; subject: string }>(path, { method: 'POST' })
        if (!controls.current || handoff.signal.aborted) return
        const chat = `https://wa.me/${phone}?text=${encodeURIComponent(`${subject}\n${url}`)}`
        if (!draft) setManualChat(chat)
        else if (!draft.closed) draft.location.replace(chat)
      }
      if (controls.current) refresh()
    } catch {
      draft?.close()
      setError(channel === 'email' ? i18n.t('Could not confirm the email. Check order history before retrying.')
        : i18n.t('Could not open WhatsApp. Check the phone number and try again.'))
    } finally {
      pendingDraft.current = null
      handoff.abort()
      setBusy(false)
    }
  }

  async function createLink() {
    if (busy) return
    setBusy(true)
    setCopied(false)
    setUrl('')
    setError('')
    try {
      const link = await fetchApi<{ url: string }>(`/admin/orders/${id}/invoice-link`, { method: 'POST' })
      if (!controls.current) return
      setUrl(link.url)
      try { await navigator.clipboard.writeText(link.url); setCopied(true) }
      catch { /* The read-only field also allows manual copying. */ }
    } catch { setError(i18n.t('Could not create the invoice link. Try again.')) }
    finally { setBusy(false) }
  }

  return <section ref={controls} aria-busy={busy} className="border-t border-border pt-3 text-sm aria-busy:opacity-60">
    <h3 className="font-semibold">{i18n.t('Invoice')}</h3>
    <div className="flex flex-wrap items-center gap-x-5 text-primary-text [&_button]:min-h-11 [&_button]:underline [&_button]:underline-offset-4">
      <InvoiceButtons id={id} admin />
      <Button variant="ghost" aria-disabled={busy} onClick={createLink}>{i18n.t('Copy new link')}</Button>
      {hasPhone && <Button variant="ghost" aria-disabled={busy} onClick={() => send('whatsapp')}>{i18n.t('Send on WhatsApp')}</Button>}
      <Button variant="ghost" aria-disabled={busy} onClick={() => send('email')}>{i18n.t('Send by email')}</Button>
    </div>
    {manualChat && <p role="status"><a href={manualChat} target="_blank" rel="noopener noreferrer" className="inline-flex items-center min-h-11 underline">{i18n.t('Open WhatsApp')}</a></p>}
    {url && <label className="block">{i18n.t('Private invoice link')}
      <input readOnly value={url} dir="ltr" onFocus={e => e.target.select()} className="block w-full min-h-11 p-2 border border-border rounded-sm" />
    </label>}
    {copied && <p role="status">{i18n.t('Link copied!')}</p>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
  </section>
}
