import { Seo } from '../components/Seo'
import { WhatsAppForm } from '../components/WhatsAppForm'
import { useLingui } from '@lingui/react'
import { ALBAHAR_BRAND } from '../lib/config'
import { i18n } from '@lingui/core'

const FIELDS = [
  { name: 'company', labelKey: 'Company', maxLength: 200 },
  { name: 'name', labelKey: 'Name', required: true, maxLength: 200 },
  { name: 'email', labelKey: 'Email', type: 'email' as const, required: true, maxLength: 200 },
  { name: 'phone', labelKey: 'Phone', maxLength: 200 },
  { name: 'details', labelKey: 'Details', required: true, multiline: true, rows: 5, placeholderKey: 'Please describe the purpose of the NDA request...', maxLength: 500 },
]

function template(f: Record<string, string>) {
  return i18n.t('NDA Request\nCompany: {company}\nName: {name}\nEmail: {email}\nPhone: {phone}\nDetails: {details}', f)
}

export function NdaPage() {
  useLingui()
  return (
    <div className="max-w-3xl mx-auto px-4 py-12">
      <Seo title={i18n.t('NDA Request')} description={`${i18n.t('NDA Request')} — ${ALBAHAR_BRAND}`} />
      <h1 className="text-3xl font-semibold font-display mb-2">{i18n.t('NDA Request')}</h1>
      <p className="text-ink-muted mb-10 max-w-2xl">
        {i18n.t('If you need to sign a Non-Disclosure Agreement (NDA) before sharing sensitive information, please fill out the form below.')}
      </p>
      <WhatsAppForm fields={FIELDS} messageTemplate={template} />
    </div>
  )
}
