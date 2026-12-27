import { useState } from 'react'
import { useLingui } from '@lingui/react'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { AdminHeading } from './AdminHeading'
import { UnsavedChanges } from './UnsavedChanges'

/** The title of a form that replaces its list. Asks before staff discard what they entered. */
export function DraftHeading({ title, changed, busy, onClose }: { title: string; changed: boolean; busy: boolean; onClose: () => void }) {
  const { i18n } = useLingui()
  const [asking, setAsking] = useState(false)
  function back() {
    if (busy) return
    if (changed) setAsking(true)
    else onClose()
  }
  return <>
    <AdminHeading title={title} back={back} />
    {asking && <ConfirmDialog message={i18n.t('Leave this page? You will lose your unsaved changes.')} onConfirm={onClose} onCancel={() => setAsking(false)} />}
    <UnsavedChanges when={changed} />
  </>
}
