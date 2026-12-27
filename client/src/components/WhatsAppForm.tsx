import { useState } from 'react'
import { Button } from './Button'
import { Field, FormError } from './shop/ShopPage'
import { useLingui } from '@lingui/react'
import { useSettings } from '../contexts/SettingsContext'
import { i18n } from '@lingui/core'

interface FormField {
  name: string
  labelKey: string
  type?: 'email' | 'tel'
  autoComplete?: string
  required?: boolean
  half?: boolean
  rows?: number
  maxLength?: number
}

interface WhatsAppFormProps {
  fields: FormField[]
  messageTemplate: (form: Record<string, string>) => string
}

export function WhatsAppForm({ fields, messageTemplate }: WhatsAppFormProps) {
  useLingui()
  const whatsapp = useSettings().settings?.whatsapp
  const [form, setForm] = useState(() => Object.fromEntries(fields.map(({ name }) => [name, ''])))
  const [error, setError] = useState('')

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!whatsapp) {
      setError(i18n.t('WhatsApp is not configured'))
      return
    }
    setError('')
    window.open(`https://wa.me/${whatsapp}?text=${encodeURIComponent(messageTemplate(form))}`, '_blank', 'noopener,noreferrer')
  }

  return (
    <form onSubmit={handleSubmit} className="shop-form">
      {fields.map(({ labelKey, ...field }) => (
        <Field key={field.name} {...field} id={`wa-${field.name}`} label={i18n.t(labelKey)} dir={field.type && 'ltr'}
          note={field.required ? undefined : i18n.t('Optional')} value={form[field.name]}
          onValue={value => setForm(form => ({ ...form, [field.name]: value }))} />
      ))}
      <FormError>{error}</FormError>
      <div className="shop-form-actions">
        <Button type="submit">{i18n.t('Continue to WhatsApp')}</Button>
        <small>{i18n.t('Review your message in WhatsApp, then press Send.')}</small>
      </div>
    </form>
  )
}
