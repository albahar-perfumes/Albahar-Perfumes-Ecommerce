import { useState } from 'react'
import { Seo } from '../components/Seo'
import { Input, Textarea } from '../components/Input'
import { Button } from '../components/Button'
import { useLingui } from '@lingui/react'
import { ALBAHAR_BRAND, WHATSAPP_NUMBER } from '../lib/config'
import { i18n } from '@lingui/core'

export function NdaPage() {
  useLingui()
  const [form, setForm] = useState({ company: '', name: '', email: '', phone: '', details: '' })
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')

  function handleChange(e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) {
    setError('')
    setForm({ ...form, [e.target.name]: e.target.value })
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!WHATSAPP_NUMBER || !form.name || !form.details) {
      setError(i18n.t('Please fill in all required fields'))
      return
    }
    const text = encodeURIComponent(
      i18n.t('NDA Request\nCompany: {company}\nName: {name}\nEmail: {email}\nPhone: {phone}\nDetails: {details}', form)
    )
    const w = window.open(`https://wa.me/${WHATSAPP_NUMBER}?text=${text}`, '_blank', 'noopener,noreferrer')
    if (w) setSent(true)
  }

  return (
    <div className="max-w-3xl mx-auto px-4 py-12">
      <Seo title={i18n.t('NDA Request')} description={`${i18n.t('NDA Request')} — ${ALBAHAR_BRAND}`} />
      <h1 className="text-3xl font-semibold font-display mb-2">
        {i18n.t('NDA Request')}
      </h1>
      <p className="text-ink-muted mb-10 max-w-2xl">
        {i18n.t('If you need to sign a Non-Disclosure Agreement (NDA) before sharing sensitive information, please fill out the form below.')}
      </p>

      <form onSubmit={handleSubmit} className="max-w-lg space-y-4">
        <div>
          <label className="block text-sm font-medium mb-1">{i18n.t('Company')}</label>
          <Input name="company" value={form.company} onChange={handleChange} maxLength={200} />
        </div>
        <div>
          <label className="block text-sm font-medium mb-1">{i18n.t('Name')}</label>
          <Input name="name" value={form.name} onChange={handleChange} required maxLength={200} />
        </div>
        <div>
          <label className="block text-sm font-medium mb-1">{i18n.t('Email')}</label>
          <Input type="email" name="email" value={form.email} onChange={handleChange} required maxLength={200} />
        </div>
        <div>
          <label className="block text-sm font-medium mb-1">{i18n.t('Phone')}</label>
          <Input name="phone" value={form.phone} onChange={handleChange} maxLength={200} />
        </div>
        <div>
          <label className="block text-sm font-medium mb-1">
            {i18n.t('Details')}
          </label>
          <Textarea name="details" value={form.details} onChange={handleChange} required rows={5} placeholder={i18n.t('Please describe the purpose of the NDA request...')} maxLength={500} />
        </div>
        <Button type="submit">{i18n.t('Send via WhatsApp')}</Button>
        {error && <p className="text-sm text-destructive mt-3">{error}</p>}
        {sent && (
          <p className="text-sm text-success">
            {i18n.t('WhatsApp opened. Please send the message to complete.')}
          </p>
        )}
      </form>
    </div>
  )
}
