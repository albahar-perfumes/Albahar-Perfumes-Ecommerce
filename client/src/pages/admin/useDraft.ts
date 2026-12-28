import { createContext, useContext, useEffect, useId } from 'react'

export type Draft = 'unsaved' | 'saving' | 'failed'

/** Orders collects here what its open forms hold, so that a notification does not discard it without asking. */
export const DraftReport = createContext<(form: string, draft?: Draft) => void>(() => {})

/** Call in the component that owns the values. Nothing is held once they are cleared or the form is gone. */
export function useDraft(draft: Draft | false) {
  const report = useContext(DraftReport)
  const form = useId()
  useEffect(() => {
    if (!draft) return
    report(form, draft)
    return () => report(form)
  }, [report, form, draft])
}
