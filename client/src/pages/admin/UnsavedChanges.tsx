import { useEffect, useState, type ReactNode } from 'react'
import { useBlocker, type Blocker } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { ConfirmDialog } from '../../components/ConfirmDialog'

/** Asks before staff leave a screen that holds unsaved changes. After a save, the screen itself leaves with the state `saved`.
 * `children` is a question that a late answer from the server can open. It waits while staff decide about leaving, so it cannot take a click meant for that decision. */
export function UnsavedChanges({ when, children }: { when: boolean; children?: ReactNode }) {
  const { i18n } = useLingui()
  const [silent, setSilent] = useState(false)
  const [question, setQuestion] = useState(0)
  const blocker: Blocker = useBlocker(({ currentLocation, nextLocation, historyAction }) => {
    if (!when || currentLocation.pathname === nextLocation.pathname
      // Back can reach a page that still has that state from an earlier save.
      || (historyAction !== 'POP' && nextLocation.state?.saved)) return false
    const asking = blocker.state === 'blocked' && !silent, open = !!document.querySelector('dialog[data-question][open]')
    // Back while another question is open, such as the one about logging out, only stays on the page.
    setSilent(!asking && open)
    // Staff can cancel and leave again before the router has reset, so an answered question must not be reused.
    if (!open) setQuestion(n => n + 1)
    return true
  })
  useEffect(() => {
    if (!when) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [when])
  useEffect(() => {
    // A save can finish while the question is open. Then there is nothing left to lose.
    if (!when && blocker.state === 'blocked') blocker.reset()
  }, [when, blocker])
  return <>
    {blocker.state === 'blocked' && !silent && <ConfirmDialog key={question} message={i18n.t('Leave this page? You will lose your unsaved changes.')} onConfirm={blocker.proceed} onCancel={blocker.reset} />}
    {(blocker.state === 'unblocked' || (blocker.state === 'blocked' && silent)) && children}
  </>
}
