import { useState } from 'react'
import { useLingui } from '@lingui/react'
import { useAuth } from '../../contexts/AuthContext'
import { hasUnsavedChanges } from '../../lib/adminApp'
import { ConfirmDialog } from '../../components/ConfirmDialog'

export function useLogout() {
  const { i18n } = useLingui()
  const { logout } = useAuth()
  const [asking, setAsking] = useState<{ unsaved: boolean }>()
  // AdminLayout handles the signed-out session.
  const dialog = asking && <ConfirmDialog message={asking.unsaved ? i18n.t('Log out? You will lose your unsaved changes.') : i18n.t('Are you sure you want to log out?')}
    onCancel={() => setAsking(undefined)} onConfirm={() => { setAsking(undefined); void logout() }} />
  return { ask: () => setAsking({ unsaved: hasUnsavedChanges() }), dialog }
}
