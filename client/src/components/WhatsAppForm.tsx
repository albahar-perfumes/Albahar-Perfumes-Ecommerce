import { useState } from 'react'
import { Input, Textarea } from './Input'
import { Button } from './Button'
import { useLingui } from '@lingui/react'
import { useSettings } from '../contexts/SettingsContext'
import { i18n } from '@lingui/core'

interface Field {
  name: string
  labelKey: string
  type?: 'text' | 'email'
  required?: boolean
  maxLength?: number
  placeholderKey?: string
  multiline?: boolean
  rows?: number
}

interface WhatsAppFormProps {
  fields: Field[]
  messageTemplate: (form: Record<string, string>) => string
}

export function WhatsAppForm({ fields, messageTemplate }: WhatsAppFormProps) {
  useLingui()
  const whatsapp = useSettings().settings?.whatsapp
  const [form, setForm] = useState<Record<string, string>>({})
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')

  function handleChange(e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) {
    setError('')
    setForm({ ...form, [e.target.name]: e.target.value })
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!whatsapp) {
      setError(i18n.t('WhatsApp is not configured'))
      return
    }
    const requiredFields = fields.filter((f) => f.required).map((f) => f.name)
    if (requiredFields.some((n) => !form[n])) {
      setError(i18n.t('Please fill in all required fields'))
      return
    }
    const text = encodeURIComponent(messageTemplate(form))
    const w = window.open(`https://wa.me/${whatsapp}?text=${text}`, '_blank', 'noopener,noreferrer')
    if (w) setSent(true)
  }

  return (
    <form onSubmit={handleSubmit} className="max-w-lg space-y-4">
      {fields.map((f) => (
        <div key={f.name}>
          <label htmlFor={`wa-${f.name}`} className="block text-sm font-medium mb-1">{i18n.t(f.labelKey)}</label>
          {f.multiline ? (
            <Textarea id={`wa-${f.name}`} name={f.name} value={form[f.name] || ''} onChange={handleChange} required={f.required} rows={f.rows || 5} placeholder={f.placeholderKey ? i18n.t(f.placeholderKey) : undefined} maxLength={f.maxLength || 500} />
          ) : (
            <Input id={`wa-${f.name}`} name={f.name} type={f.type || 'text'} value={form[f.name] || ''} onChange={handleChange} required={f.required} maxLength={f.maxLength || 200} />
          )}
        </div>
      ))}
      <Button type="submit">{i18n.t('Send via WhatsApp')}</Button>
      {error && <p className="text-sm text-destructive mt-3">{error}</p>}
      {sent && (
        <p className="text-sm text-success">
          {i18n.t('WhatsApp opened. Please send the message to complete.')}
        </p>
      )}
    </form>
  )
}
