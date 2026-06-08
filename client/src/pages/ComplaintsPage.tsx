import { useState } from 'react'
import { useLocale } from '../contexts/LocaleContext'
import { Seo } from '../components/Seo'
import { Input, Textarea } from '../components/Input'
import { Button } from '../components/Button'
import { useLingui } from '@lingui/react'
import { ALBAHAR_BRAND, WHATSAPP_NUMBER } from '../lib/config'
import { i18n } from '@lingui/core'

export function ComplaintsPage() {
  useLingui()
  const { locale } = useLocale()
  const [form, setForm] = useState({ name: '', email: '', subject: '', message: '' })
  const [sent, setSent] = useState(false)

  function handleChange(e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) {
    setForm({ ...form, [e.target.name]: e.target.value })
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!WHATSAPP_NUMBER || !form.name || !form.message) return
    const text = encodeURIComponent(
      locale === 'ar'
        ? `شكوى من: ${form.name}\nالبريد: ${form.email}\nالموضوع: ${form.subject}\nالرسالة: ${form.message}`
        : `Complaint from: ${form.name}\nEmail: ${form.email}\nSubject: ${form.subject}\nMessage: ${form.message}`
    )
    const w = window.open(`https://wa.me/${WHATSAPP_NUMBER}?text=${text}`, '_blank', 'noopener,noreferrer')
    if (w) setSent(true)
  }

  return (
    <div className="max-w-3xl mx-auto px-4 py-12">
      <Seo title={i18n.t('Complaints')} description={`${i18n.t('Complaints')} — ${ALBAHAR_BRAND}`} />
      <h1 className="text-3xl font-bold mb-2">
        {i18n.t('Complaints')}
      </h1>
      <p className="text-ink-muted mb-10 max-w-2xl">
        {locale === 'ar'
          ? 'نرحب بملاحظاتكم وشكاويكم. يرجى تعبئة النموذج أدناه وسيتم الرد عليكم في أقرب وقت.'
          : 'We welcome your feedback and complaints. Please fill out the form below and we will get back to you as soon as possible.'}
      </p>

      <form onSubmit={handleSubmit} className="max-w-lg space-y-4">
        <div>
          <label className="block text-sm font-medium mb-1">{i18n.t('Name')}</label>
          <Input name="name" value={form.name} onChange={handleChange} required />
        </div>
        <div>
          <label className="block text-sm font-medium mb-1">{i18n.t('Email')}</label>
          <Input type="email" name="email" value={form.email} onChange={handleChange} required />
        </div>
        <div>
          <label className="block text-sm font-medium mb-1">{i18n.t('Subject')}</label>
          <Input name="subject" value={form.subject} onChange={handleChange} />
        </div>
        <div>
          <label className="block text-sm font-medium mb-1">{i18n.t('Message')}</label>
          <Textarea name="message" value={form.message} onChange={handleChange} required rows={5} />
        </div>
        <Button type="submit">{i18n.t('Send via WhatsApp')}</Button>
        {sent && (
          <p className="text-sm text-green-600">
            {locale === 'ar' ? 'تم فتح واتساب. يرجى إرسال الرسالة لإكمال العملية.' : i18n.t('WhatsApp opened. Please send the message to complete.')}
          </p>
        )}
      </form>
    </div>
  )
}
