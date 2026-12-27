import { Seo } from '../components/Seo'
import { WhatsAppForm } from '../components/WhatsAppForm'
import { SplitPage } from '../components/shop/ShopPage'
import { useLingui } from '@lingui/react'
import { ALBAHAR_BRAND } from '../lib/config'
import { i18n } from '@lingui/core'

const FIELDS = [
  { name: 'name', labelKey: 'Name', required: true, half: true, maxLength: 200, autoComplete: 'name' },
  { name: 'email', labelKey: 'Email', type: 'email' as const, required: true, half: true, maxLength: 200, autoComplete: 'email' },
  { name: 'subject', labelKey: 'Subject', maxLength: 200 },
  { name: 'message', labelKey: 'Message', required: true, rows: 4, maxLength: 500 },
]

function template(f: Record<string, string>) {
  return i18n.t('Complaint from: {name}\nEmail: {email}\nSubject: {subject}\nMessage: {message}', f)
}

export function ComplaintsPage() {
  useLingui()
  return (
    <SplitPage title={i18n.t('Complaints')} intro={i18n.t('Tell us what happened and we will reply as soon as possible.')}>
      <Seo title={i18n.t('Complaints')} description={`${i18n.t('Complaints')} — ${ALBAHAR_BRAND}`} />
      <WhatsAppForm fields={FIELDS} messageTemplate={template} />
    </SplitPage>
  )
}
