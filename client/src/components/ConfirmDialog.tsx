import { useEffect, useRef } from 'react'
import { Button } from './Button'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'

interface ConfirmDialogProps {
  message: string
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({ message, onConfirm, onCancel }: ConfirmDialogProps) {
  useLingui()
  const dialogRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const prevActive = document.activeElement as HTMLElement | null
    dialogRef.current?.focus()

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onCancel()
      if (e.key === 'Enter') { e.preventDefault(); onConfirm(); return }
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
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      if (prevActive && prevActive !== document.body) {
        try { prevActive.focus() } catch { /* element may no longer be in DOM */ }
      }
    }
  }, [onCancel, onConfirm])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 animate-fade-in" role="dialog" aria-modal="true" aria-labelledby="confirm-msg">
      <div ref={dialogRef} tabIndex={-1} className="bg-surface-raised rounded-lg p-6 max-w-sm mx-4 shadow-[0_8px_32px_oklch(0_0_0/0.15)] outline-none animate-scale-in">
        <p id="confirm-msg" className="text-sm mb-6">{message}</p>
        <div className="flex gap-3 justify-end">
          <Button onClick={onCancel} variant="ghost">{i18n.t('Cancel')}</Button>
          <Button onClick={onConfirm}>{i18n.t('Confirm')}</Button>
        </div>
      </div>
    </div>
  )
}
