import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

interface EmptyStateProps {
  icon?: ReactNode
  title: string
  description?: string
  ctaText?: string
  ctaTo?: string
  ctaOnClick?: () => void
  ctaBusy?: boolean
}

export function EmptyState({ icon, title, description, ctaText, ctaTo, ctaOnClick, ctaBusy }: EmptyStateProps) {
  return (
    <div className="text-center py-12 px-4 animate-fade-in">
      {icon && <div className="text-5xl mb-4 text-ink-dim/30">{icon}</div>}
      {!icon && (
        <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-surface flex items-center justify-center">
          <svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="text-ink-dim/40">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
            <polyline points="14 2 14 8 20 8"/>
            <line x1="16" y1="13" x2="8" y2="13"/>
            <line x1="16" y1="17" x2="8" y2="17"/>
            <polyline points="10 9 9 9 8 9"/>
          </svg>
        </div>
      )}
      <h3 className="text-lg font-semibold mb-2">{title}</h3>
      {description && <p className="text-sm text-ink-dim mb-6 max-w-md mx-auto">{description}</p>}
      {ctaText && ctaTo && (
        <Link to={ctaTo} className="inline-block bg-[var(--color-primary-button)] text-white px-6 py-2.5 rounded-md hover:brightness-110 active:scale-[0.98] transition-transform duration-200 ease-out text-sm font-medium">
          {ctaText}
        </Link>
      )}
      {ctaText && ctaOnClick && !ctaTo && (
        <button type="button" aria-disabled={ctaBusy} aria-busy={ctaBusy} onClick={ctaBusy ? undefined : ctaOnClick} className="inline-block bg-[var(--color-primary-button)] text-white px-6 py-2.5 rounded-md hover:brightness-110 active:scale-[0.98] transition-transform duration-200 ease-out text-sm font-medium">
          {ctaText}
        </button>
      )}
    </div>
  )
}
