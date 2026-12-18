import { useEffect, useRef, useState } from 'react'

// A disabled fieldset drops keyboard focus while the write is pending.
export function useFailedSaveFocus(failed: boolean) {
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (failed && document.activeElement === document.body) field.current?.focus()
  }, [failed])
  return field
}

// The list is replaced while it reloads. Restore focus by record, not by DOM node.
export function useInlineEditor<T extends { id: number }>(loading: boolean) {
  const [editor, setEditor] = useState<T | 'new' | null>(null)
  const returnTo = useRef<{ target: number | 'new'; fromCancel: boolean } | null>(null)
  const add = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (editor || !returnTo.current) return
    const { target, fromCancel } = returnTo.current
    // Add stays mounted. Only a row action needs to wait for the refreshed list.
    if (loading && target !== 'new') return
    returnTo.current = null
    if (document.activeElement !== document.body && !(fromCancel && document.activeElement === add.current)) return
    const row = target === 'new' ? null : document.querySelector<HTMLButtonElement>(`[data-edit-id="${target}"]`)
    ;(row ?? add.current)?.focus()
  }, [editor, loading])

  function close() {
    if (!editor) return
    // Cancel becomes Add on close. Tabbing to Add later is a separate choice.
    returnTo.current = { target: editor === 'new' ? 'new' : editor.id, fromCancel: document.activeElement === add.current }
    setEditor(null)
  }
  return { editor, add, open: setEditor, close }
}
