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
  const returnTo = useRef<number | 'new' | null>(null)
  const add = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (editor || loading || returnTo.current === null) return
    const button = document.querySelector<HTMLButtonElement>(`[data-edit-id="${returnTo.current}"]`)
    returnTo.current = null
    if (button) button.focus()
    else add.current?.focus()
  }, [editor, loading])

  function open(item: T | 'new') {
    returnTo.current = item === 'new' ? 'new' : item.id
    setEditor(item)
  }
  return { editor, add, open, close: () => setEditor(null) }
}
