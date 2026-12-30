import { useState } from 'react'
import { useLingui } from '@lingui/react'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { UnsavedChanges } from './UnsavedChanges'

/** `UnsavedChanges` for a screen where staff can also lose entries without leaving it. `ask` runs an action, after the same question if it loses entries. */
export function useUnsavedChanges(when: boolean) {
  const { i18n } = useLingui()
  const [asking, setAsking] = useState<{ action: () => void }>()
  const dialog = <>
    <UnsavedChanges when={when} />
    {asking && <ConfirmDialog message={i18n.t('Leave this page? You will lose your unsaved changes.')}
      onConfirm={() => { setAsking(undefined); asking.action() }} onCancel={() => setAsking(undefined)} />}
  </>
  return { dialog, ask: (loses: boolean, action: () => void) => { if (loses) setAsking({ action }); else action() } }
}

/** Whether a form holds anything other than the values it opened with. */
export function isEdited(form: HTMLFormElement) {
  return [...form.elements].some(field => field instanceof HTMLInputElement && field.type === 'checkbox' ? field.checked !== field.defaultChecked
    : (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) && field.value !== field.defaultValue)
}
