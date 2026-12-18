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
    const target = returnTo.current
    // Add stays mounted. Only a row action needs to wait for the refreshed list.
    if (editor || target === null || (loading && target !== 'new')) return
    returnTo.current = null
    if (document.activeElement !== document.body && document.activeElement !== add.current) return
    const row = target === 'new' ? null : document.querySelector<HTMLButtonElement>(`[data-edit-id="${target}"]`)
    ;(row ?? add.current)?.focus()
  }, [editor, loading])

  function open(item: T | 'new') {
    returnTo.current = item === 'new' ? 'new' : item.id
    setEditor(item)
  }
  return { editor, add, open, close: () => setEditor(null) }
}
