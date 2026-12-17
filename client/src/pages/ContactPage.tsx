import { useState } from 'react'
import { SocialIcons } from '../components/SocialIcons'
import { useSettings } from '../contexts/SettingsContext'
import { Seo } from '../components/Seo'
import { Input, Textarea } from '../components/Input'
import { Button } from '../components/Button'
import { ALBAHAR_BRAND } from '../lib/config'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'

export function ContactPage() {
  useLingui()
  const { settings } = useSettings()
  const [form, setForm] = useState({ name: '', email: '', subject: '', phone: '', message: '' })
  const [sent, setSent] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')

  function handleChange(e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) {
    setForm({ ...form, [e.target.name]: e.target.value })
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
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
      setSent(true)
      setForm({ name: '', email: '', subject: '', phone: '', message: '' })
    } catch (err) {
      setError(err instanceof Error ? err.message : i18n.t('Failed to send message'))
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="max-w-7xl mx-auto px-4 py-12">
      <Seo title={i18n.t('Contact Us')} description={i18n.t('Get in touch with {brand} in Kuwait', { brand: ALBAHAR_BRAND })} />
      <h1 className="text-3xl font-semibold font-display mb-2">{i18n.t('Contact Us')}</h1>
      <p className="text-ink-muted mb-10 max-w-2xl">
        {i18n.t('Get in touch with {brand}. Visit our office, send us a message, or reach out on social media.', { brand: ALBAHAR_BRAND })}
      </p>

      <div className="grid md:grid-cols-2 gap-12">
        <div>
          <h2 className="text-xl font-semibold font-display mb-4">{i18n.t('Our Location')}</h2>
          <div className="space-y-4 text-sm text-ink-muted leading-relaxed">
            <p>{i18n.t('Kuwait City, Al-Qibla, Al-Mubarakiya, Block 7')}</p>
            <p>{i18n.t('Abdulla Al Salem Street, Commercial Building 96 (Al-Hafeez Building)')}</p>
            <p>{i18n.t('Ground Floor, Shop 2, Address Automated Number 20746184')}</p>
            <p>{i18n.t('Office hours: Sun–Thu, 9 AM – 6 PM')}</p>
            {settings && <p><a dir="ltr" className="inline-flex min-h-11 items-center underline" href={`tel:${settings.phone}`}>{settings.phone}</a></p>}
            {settings?.email && <p><a dir="ltr" className="inline-flex min-h-11 items-center underline break-all" href={`mailto:${settings.email}`}>{settings.email}</a></p>}
          </div>

          <h2 className="text-xl font-semibold font-display mt-8 mb-4">{i18n.t('Follow Us')}</h2>
          <SocialIcons size="md" />
        </div>

        <div>
          <h2 className="text-xl font-semibold font-display mb-4">{i18n.t('Send a Message')}</h2>
          {sent ? (
            <div className="p-6 rounded-lg border border-neutral-border bg-success-subtle text-center">
              <svg className="w-12 h-12 text-success mx-auto mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <p className="text-lg font-semibold text-success">{i18n.t('Message sent! We\'ll get back to you soon')}</p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="contact-name" className="block text-sm font-medium mb-1">{i18n.t('Name')}</label>
                <Input id="contact-name" name="name" value={form.name} onChange={handleChange} required maxLength={200} />
              </div>
              <div>
                <label htmlFor="contact-email" className="block text-sm font-medium mb-1">{i18n.t('Email')}</label>
                <Input id="contact-email" type="email" name="email" value={form.email} onChange={handleChange} required maxLength={200} />
              </div>
              <div>
                <label htmlFor="contact-subject" className="block text-sm font-medium mb-1">{i18n.t('Subject')}</label>
                <Input id="contact-subject" name="subject" value={form.subject} onChange={handleChange} required maxLength={200} />
              </div>
              <div>
                <label htmlFor="contact-phone" className="block text-sm font-medium mb-1">{i18n.t('Phone')}</label>
                <Input id="contact-phone" type="tel" name="phone" value={form.phone} onChange={handleChange} required pattern="[0-9]*" inputMode="numeric" />
              </div>
              <div>
                <label htmlFor="contact-message" className="block text-sm font-medium mb-1">{i18n.t('Message')}</label>
                <Textarea id="contact-message" name="message" value={form.message} onChange={handleChange} required rows={4} maxLength={500} />
              </div>
              {error && <p className="text-sm text-destructive">{error}</p>}
              <Button type="submit" disabled={sending}>
                {sending ? i18n.t('Sending...') : i18n.t('Send Message')}
              </Button>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}
