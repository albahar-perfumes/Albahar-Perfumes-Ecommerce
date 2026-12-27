import { Seo } from '../components/Seo'
import { WhatsAppForm } from '../components/WhatsAppForm'
import { SplitPage } from '../components/shop/ShopPage'
import { useLingui } from '@lingui/react'
import { ALBAHAR_BRAND } from '../lib/config'
import { i18n } from '@lingui/core'

const FIELDS = [
  { name: 'name', labelKey: 'Name', required: true, half: true, maxLength: 200, autoComplete: 'name' },
  { name: 'company', labelKey: 'Company', half: true, maxLength: 200, autoComplete: 'organization' },
  { name: 'email', labelKey: 'Email', type: 'email' as const, required: true, half: true, maxLength: 200, autoComplete: 'email' },
  { name: 'phone', labelKey: 'Phone', type: 'tel' as const, half: true, maxLength: 200, autoComplete: 'tel' },
  { name: 'details', labelKey: 'Details', required: true, rows: 4, maxLength: 500 },
]

function template(f: Record<string, string>) {
  return i18n.t('NDA Request\nCompany: {company}\nName: {name}\nEmail: {email}\nPhone: {phone}\nDetails: {details}', f)
}

export function NdaPage() {
  useLingui()
  return (
    <SplitPage title={i18n.t('NDA Request')} intro={i18n.t('If you need a Non-Disclosure Agreement before you share sensitive information, fill in this form.')}>
      <Seo title={i18n.t('NDA Request')} description={`${i18n.t('NDA Request')} — ${ALBAHAR_BRAND}`} />
      <WhatsAppForm fields={FIELDS} messageTemplate={template} />
    </SplitPage>
  )
}
