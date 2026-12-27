import { useEffect, useRef, useState } from 'react'
import { useSettings } from '../contexts/SettingsContext'
import { Seo } from '../components/Seo'
import { Button } from '../components/Button'
import { Skeleton } from '../components/Skeleton'
import { ShopIcon } from '../components/shop/ShopIcon'
import { Field, FormError, PageHead, SubmitButton } from '../components/shop/ShopPage'
import { ALBAHAR_BRAND } from '../lib/config'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'

// The form, and the focus inside it, is gone once the message is sent.
const takeFocus = (node: HTMLElement | null) => node?.focus()

export function ContactPage() {
  useLingui()
  const { settings, failed, reload } = useSettings()
  const [form, setForm] = useState({ name: '', email: '', subject: '', phone: '', message: '' })
  // The height of the sent form. On phones the confirmation keeps it, so the location below stays where it is.
  const [sent, setSent] = useState(0)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')

  // Loading the shop details removes Retry, which can have the focus. A tap in Safari leaves it on the page around it.
  const place = useRef<HTMLHeadingElement>(null)
  const retried = useRef(false)
  useEffect(() => {
    if (!settings || !retried.current) return
    retried.current = false
    if (document.activeElement?.matches('body, main')) place.current?.focus()
  }, [settings])

  const field = (name: keyof typeof form) => ({
    id: `contact-${name}`, name, required: true, value: form[name], onValue: (value: string) => setForm(form => ({ ...form, [name]: value })),
  })

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const { offsetHeight } = e.currentTarget
    setError('')
    setSending(true)
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })
      if (!res.ok) {
        if (res.status === 503) throw new Error(i18n.t('Failed to send message'))
        const d = await res.json()
        throw new Error(d.error || i18n.t('Failed to send message'))
      }
      setSent(offsetHeight)
      setForm({ name: '', email: '', subject: '', phone: '', message: '' })
    } catch (err) {
      setError(err instanceof Error ? err.message : i18n.t('Failed to send message'))
    } finally {
      setSending(false)
    }
  }

  const socials = settings ? [
    [i18n.t('Instagram'), settings.instagram], [i18n.t('Facebook'), settings.facebook],
    [i18n.t('Snapchat'), settings.snapchat], [i18n.t('TikTok'), settings.tiktok],
  ].filter(([, url]) => url) : []

  return (
    <div className="shop-page">
      <Seo title={i18n.t('Contact Us')} description={i18n.t('Get in touch with {brand} in Kuwait', { brand: ALBAHAR_BRAND })} />
      <PageHead title={i18n.t('Contact Us')} intro={i18n.t('Visit us in Al-Mubarakiya or send a message.')} />
      <div className="shop-columns-2">
        <div className="shop-panel">
          <h2>{i18n.t('Send a Message')}</h2>
          {sent ? (
            <div className="shop-sent" style={{ '--sent': `${sent}px` } as React.CSSProperties}>
              <p role="status" tabIndex={-1} ref={takeFocus}><ShopIcon name="check" />{i18n.t('Message sent! We\'ll get back to you soon')}</p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="shop-form">
              <Field {...field('name')} label={i18n.t('Name')} half maxLength={200} autoComplete="name" />
              <Field {...field('phone')} label={i18n.t('Phone')} type="tel" half dir="ltr" pattern="[0-9]*" inputMode="numeric" autoComplete="tel" />
              <Field {...field('email')} label={i18n.t('Email')} type="email" dir="ltr" maxLength={200} autoComplete="email" />
              <Field {...field('subject')} label={i18n.t('Subject')} maxLength={200} />
              <Field {...field('message')} label={i18n.t('Message')} rows={4} maxLength={500} />
              <FormError>{error}</FormError>
              <div className="shop-form-actions">
                <SubmitButton busy={sending}>{sending ? i18n.t('Sending...') : i18n.t('Send Message')}</SubmitButton>
              </div>
            </form>
          )}
        </div>
        <div className="shop-place">
          <h2 ref={place} tabIndex={-1}>{i18n.t('Our Location')}</h2>
          <address>
            {i18n.t('Kuwait City, Al-Qibla, Al-Mubarakiya, Block 7')}<br />
            {i18n.t('Abdulla Al Salem Street, Commercial Building 96 (Al-Hafeez Building)')}<br />
            {i18n.t('Ground Floor, Shop 2, Automated Address Number 20746184')}
          </address>
          <p>{i18n.t('Sunday to Thursday, 9 AM to 6 PM')}</p>
          {!settings && failed ? <>
            <FormError>{i18n.t('Failed to load data')}</FormError>
            <Button type="button" variant="ghost" onClick={() => { retried.current = true; reload() }}>{i18n.t('Retry')}</Button>
          </> : <>
            <div className="shop-links">
              {settings ? <>
                {settings.phone && <a dir="ltr" className="shop-link" href={`tel:${settings.phone}`}>{settings.phone}</a>}
                {settings.email && <a dir="ltr" className="shop-link" href={`mailto:${settings.email}`}>{settings.email}</a>}
              </> : <span className="shop-link"><Skeleton /></span>}
            </div>
            <h2>{i18n.t('Follow Us')}</h2>
            <div className="shop-links">
              {settings ? socials.map(([name, url]) => <a key={name} className="shop-link" href={url} target="_blank" rel="noopener noreferrer">{name}</a>)
                : <span className="shop-link"><Skeleton /></span>}
            </div>
          </>}
        </div>
      </div>
    </div>
  )
}
