import { useEffect } from 'react'
import { useBlocker } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { ConfirmDialog } from '../../components/ConfirmDialog'

/** Asks before staff leave a screen that holds unsaved changes. After a save, the screen itself leaves with the state `saved`. */
export function UnsavedChanges({ when }: { when: boolean }) {
  const { i18n } = useLingui()
  const blocker = useBlocker(({ currentLocation, nextLocation, historyAction }) => when && currentLocation.pathname !== nextLocation.pathname
    // Back can reach a page that still has that state from an earlier save.
    && (historyAction === 'POP' || !nextLocation.state?.saved))
  useEffect(() => {
    if (!when) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [when])
  return blocker.state === 'blocked' && <ConfirmDialog message={i18n.t('Leave this page? You will lose your unsaved changes.')} onConfirm={blocker.proceed} onCancel={blocker.reset} />
}
