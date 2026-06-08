import { useState } from 'react'
import { useLocale } from '../contexts/LocaleContext'
import { Seo } from '../components/Seo'
import { Input, Textarea } from '../components/Input'
import { Button } from '../components/Button'
import { useLingui } from '@lingui/react'
import { ALBAHAR_BRAND, WHATSAPP_NUMBER } from '../lib/config'
import { i18n } from '@lingui/core'

export function NdaPage() {
  useLingui()
  const { locale } = useLocale()
  const [form, setForm] = useState({ company: '', name: '', email: '', phone: '', details: '' })
  const [sent, setSent] = useState(false)

  function handleChange(e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) {
    setForm({ ...form, [e.target.name]: e.target.value })
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!WHATSAPP_NUMBER || !form.name || !form.details) return
    const text = encodeURIComponent(
      locale === 'ar'
        ? `طلب اتفاقية عدم إفصاح\nالشركة: ${form.company}\nالاسم: ${form.name}\nالبريد: ${form.email}\nالهاتف: ${form.phone}\nالتفاصيل: ${form.details}`
        : `NDA Request\nCompany: ${form.company}\nName: ${form.name}\nEmail: ${form.email}\nPhone: ${form.phone}\nDetails: ${form.details}`
    )
    const w = window.open(`https://wa.me/${WHATSAPP_NUMBER}?text=${text}`, '_blank', 'noopener,noreferrer')
    if (w) setSent(true)
  }

  return (
    <div className="max-w-3xl mx-auto px-4 py-12">
      <Seo title={i18n.t('NDA Request')} description={`${i18n.t('NDA Request')} — ${ALBAHAR_BRAND}`} />
      <h1 className="text-3xl font-bold mb-2">
        {i18n.t('NDA Request')}
      </h1>
      <p className="text-ink-muted mb-10 max-w-2xl">
        {locale === 'ar'
          ? 'إذا كنت ترغب في توقيع اتفاقية عدم إفصاح (NDA) قبل مشاركة معلومات حساسة، يرجى تعبئة النموذج أدناه.'
          : 'If you need to sign a Non-Disclosure Agreement (NDA) before sharing sensitive information, please fill out the form below.'}
      </p>

      <form onSubmit={handleSubmit} className="max-w-lg space-y-4">
        <div>
          <label className="block text-sm font-medium mb-1">{i18n.t('Company')}</label>
          <Input name="company" value={form.company} onChange={handleChange} />
        </div>
        <div>
          <label className="block text-sm font-medium mb-1">{i18n.t('Name')}</label>
          <Input name="name" value={form.name} onChange={handleChange} required />
        </div>
        <div>
          <label className="block text-sm font-medium mb-1">{i18n.t('Email')}</label>
          <Input type="email" name="email" value={form.email} onChange={handleChange} required />
        </div>
        <div>
          <label className="block text-sm font-medium mb-1">{i18n.t('Phone')}</label>
          <Input name="phone" value={form.phone} onChange={handleChange} />
        </div>
        <div>
          <label className="block text-sm font-medium mb-1">
            {i18n.t('Details')}
          </label>
          <Textarea name="details" value={form.details} onChange={handleChange} required rows={5} placeholder={locale === 'ar' ? 'يرجى توضيح الغرض من طلب الاتفاقية...' : 'Please describe the purpose of the NDA request...'} />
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
