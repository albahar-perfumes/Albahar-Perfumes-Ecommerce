import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useBlocker, type Blocker } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { ConfirmDialog } from '../../components/ConfirmDialog'

/** Asks before staff leave a screen that holds unsaved changes. After a save, the screen itself leaves with the state `saved`.
 * An open modal dialog blocks the rest of the page, so pass it as `within` to ask inside it. */
export function UnsavedChanges({ when, within }: { when: boolean; within?: HTMLElement }) {
  const { i18n } = useLingui()
  const [silent, setSilent] = useState(false)
  const blocker: Blocker = useBlocker(({ currentLocation, nextLocation, historyAction }) => {
    if (!when || currentLocation.pathname === nextLocation.pathname
      // Back can reach a page that still has that state from an earlier save.
      || (historyAction !== 'POP' && nextLocation.state?.saved)) return false
    // Back while another question is open, such as the one about logging out, only stays on the page. A second question would take the focus from the one staff see.
    const asking = blocker.state === 'blocked' && !silent
    setSilent(!asking && !!document.querySelector('[role=dialog][aria-modal=true]'))
    return true
  })
  useEffect(() => {
    if (!when) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [when])
  if (blocker.state !== 'blocked' || silent) return null
  const question = <ConfirmDialog message={i18n.t('Leave this page? You will lose your unsaved changes.')} onConfirm={blocker.proceed} onCancel={blocker.reset} />
  return within ? createPortal(question, within) : question
}
