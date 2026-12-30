import { useEffect, useId, useLayoutEffect, useRef } from 'react'
import { Button } from './Button'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'

interface ConfirmDialogProps {
  message: string
  onConfirm: () => void
  onCancel: () => void
}

/** A native modal dialog, so nothing behind it can take the focus or Escape, not even another open dialog. */
export function ConfirmDialog({ message, onConfirm, onCancel }: ConfirmDialogProps) {
  useLingui()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const messageId = useId()
  const answered = useRef(false)

  // Closing before React removes the dialog returns focus to the control that opened it.
  useLayoutEffect(() => {
    const element = dialogRef.current
    return () => element?.close()
  }, [])

  useEffect(() => {
    dialogRef.current?.showModal()
    dialogRef.current?.querySelector('button')?.focus()

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Tab') {
        const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        )
        if (!focusable || focusable.length === 0) return
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        if (e.shiftKey) {
          if (document.activeElement === first) { e.preventDefault(); last.focus() }
        } else {
          if (document.activeElement === last) { e.preventDefault(); first.focus() }
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [])

  // The dialog can stay mounted for a moment after the answer, while its close event arrives.
  function answer(action: () => void) {
    if (answered.current) return
    answered.current = true
    // The action can move the focus, which an open modal dialog would prevent.
    dialogRef.current?.close()
    action()
  }

  return (
    <dialog ref={dialogRef} data-question aria-labelledby={messageId}
      className="open:flex items-center justify-center fixed inset-0 m-0 size-full max-w-none max-h-none bg-black/50 text-ink backdrop:bg-transparent animate-fade-in"
      onCancel={e => { e.preventDefault(); answer(onCancel) }}
      onClose={() => {
        // Browsers close the dialog without asking after a second Escape.
        if (dialogRef.current && !dialogRef.current.open) answer(onCancel)
      }}>
      <div className="bg-surface-raised rounded-lg p-[min(1.5rem,6vw)] max-w-sm mx-[min(1rem,4vw)] max-h-[95dvh] overflow-y-auto shadow-[0_8px_32px_oklch(0_0_0/0.15)] outline-none animate-scale-in">
        <p id={messageId} className="text-sm mb-6">{message}</p>
        <div className="flex flex-wrap gap-3 justify-end [&_button]:shrink-0 [&_button]:whitespace-nowrap [&_button]:min-h-11 [&_button]:min-w-11">
          <Button type="button" onClick={() => answer(onCancel)} variant="ghost">{i18n.t('Cancel')}</Button>
          <Button type="button" onClick={() => answer(onConfirm)}>{i18n.t('Confirm')}</Button>
        </div>
      </div>
    </dialog>
  )
}
