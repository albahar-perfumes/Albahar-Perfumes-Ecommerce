import { type ReactNode } from 'react'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'

export function PricingState(props: PageStateProps) {
  const { i18n } = useLingui()
  if (props.loading) return <div role="status" aria-label={i18n.t('Loading...')} className="space-y-4 py-4">
    <div className="h-10 bg-surface rounded-sm" /><div className="h-10 w-2/3 bg-surface rounded-sm" />
  </div>
  return <PageState {...props} error={props.error ? i18n.t('Load failed') : null} />
}

interface PageStateProps {
  loading?: boolean
  error?: string | null
  empty?: boolean
  emptyMessage?: string
  loadingMessage?: string
  children?: ReactNode
}

export function PageState({ loading, error, empty, emptyMessage, loadingMessage, children }: PageStateProps) {
  useLingui()
  if (loading) {
    return <div className="text-center py-12 text-ink-dim animate-fade-in" role="status" aria-live="polite">{loadingMessage || i18n.t('Loading...')}</div>
  }
  if (error) {
    return <div className="text-center py-12 text-destructive animate-fade-in" role="alert">{error}</div>
  }
  if (empty) {
    return <div className="text-center py-12 text-ink-dim animate-fade-in" role="status">{emptyMessage || i18n.t('No data')}</div>
  }
  return <>{children}</>
}
