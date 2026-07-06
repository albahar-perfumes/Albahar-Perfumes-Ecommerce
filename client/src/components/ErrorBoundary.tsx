import { Component, type ReactNode, type ErrorInfo } from 'react'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'

interface Props {
  children: ReactNode
}

interface State {
  error: Error | null
}

class ErrorBoundaryInner extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('ErrorBoundary caught:', error, info)
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex flex-col items-center justify-center min-h-[50vh] px-4 text-center">
          <div className="text-5xl mb-4 text-destructive">!</div>
          <h1 className="text-xl font-semibold font-display mb-2">{i18n.t('Something went wrong')}</h1>
          <p className="text-ink-dim mb-4">{i18n.t('An unexpected error occurred. Please try refreshing the page.')}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-4 py-2 bg-[var(--color-primary-button)] text-white rounded-md hover:brightness-110 active:scale-[0.98] transition-transform duration-200 ease-out"
          >
            {i18n.t('Refresh Page')}
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

export function ErrorBoundary({ children }: Props) {
  useLingui()
  return <ErrorBoundaryInner key={String(i18n.locale)}>{children}</ErrorBoundaryInner>
}
