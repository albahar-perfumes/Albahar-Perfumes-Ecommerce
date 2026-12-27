import { useLingui } from '@lingui/react'
import { AdminHeading } from './AdminHeading'

export default function AdminNotFound() {
  const { i18n } = useLingui()
  return <>
    <AdminHeading title={i18n.t('Page Not Found')} />
    <p>{i18n.t('The page you\'re looking for doesn\'t exist.')}</p>
  </>
}
