import { Seo } from '../components/Seo'
import { WhatsAppForm } from '../components/WhatsAppForm'
import { useLingui } from '@lingui/react'
import { ALBAHAR_BRAND } from '../lib/config'
import { i18n } from '@lingui/core'

const FIELDS = [
  { name: 'name', labelKey: 'Name', required: true, maxLength: 200 },
  { name: 'email', labelKey: 'Email', type: 'email' as const, required: true, maxLength: 200 },
  { name: 'subject', labelKey: 'Subject', maxLength: 200 },
  { name: 'message', labelKey: 'Message', required: true, multiline: true, rows: 5, maxLength: 500 },
]

function template(f: Record<string, string>) {
  return i18n.t('Complaint from: {name}\nEmail: {email}\nSubject: {subject}\nMessage: {message}', f)
}

export function ComplaintsPage() {
  useLingui()
  return (
    <div className="max-w-3xl mx-auto px-4 py-12">
      <Seo title={i18n.t('Complaints')} description={`${i18n.t('Complaints')} — ${ALBAHAR_BRAND}`} />
      <h1 className="text-3xl font-semibold font-display mb-2">{i18n.t('Complaints')}</h1>
      <p className="text-ink-muted mb-10 max-w-2xl">
        {i18n.t('We welcome your feedback and complaints. Please fill out the form below and we will get back to you as soon as possible.')}
      </p>
      <WhatsAppForm fields={FIELDS} messageTemplate={template} />
    </div>
  )
}
