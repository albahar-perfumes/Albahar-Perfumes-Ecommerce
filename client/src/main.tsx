import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HelmetProvider } from 'react-helmet-async'
import { I18nProvider } from '@lingui/react'
import { i18n } from '@lingui/core'
import { messages as arMessages } from './i18n/ar/messages'
import { messages as enMessages } from './i18n/en/messages'
import * as Sentry from '@sentry/react'
import './index.css'
import './lib/served.css'
import App from './App'
import { captureOrderSource } from './lib/orderSource'
import { initializeTracking } from './lib/trackers'
import { restoreShoppingActions } from './lib/events'
import { adminDocument, router } from './lib/routes'
import { startAdminApp } from './lib/adminApp'

const SENTRY_DSN = import.meta.env.VITE_SENTRY_DSN
if (SENTRY_DSN && !adminDocument) {
  Sentry.init({
    dsn: SENTRY_DSN,
    integrations: [Sentry.browserTracingIntegration()],
    tracesSampleRate: 0.1,
    ignoreErrors: [
      /webkit\.messageHandlers/,
      /hxp-chat-suppression/,
      /invoking postMessage/,
      /__call_labs_unified_bridge/,
      // Facebook/Instagram Android in-app browser bridge throws this from its injected
      // navigation_performance_logger script when its Java bridge is GC'd (teardown race).
      // Not our code; Sentry's own default filter only covers this from SDK 9.2.0.
      /Java object is gone/i,
    ],
    beforeSend(event) {
      const frames = event.exception?.values?.flatMap(v => v.stacktrace?.frames ?? []) ?? []
      if (frames.some(f => f.filename?.includes('cloudflareinsights.com'))) return null
      // TikTok in-app webview injects helper scripts that throw document-sourced
      // SyntaxErrors inside the page (top frame is the HTML itself, no module).
      // Same third-party-noise class as the Cloudflare/FB/Instagram filters above.
      const topFrame = frames[0]
      const browserName = String(event.contexts?.browser?.name ?? '')
      if (
        /TikTok/i.test(browserName) &&
        event.exception?.values?.some(v => v.type === 'SyntaxError') &&
        topFrame &&
        (!topFrame.filename || topFrame.filename === event.request?.url)
      ) return null
      return event
    },
  })
}

if (adminDocument) startAdminApp()
else captureOrderSource()
i18n.load('ar', arMessages)
i18n.load('en', enMessages)
// The initial HTML already resolved the saved preference and page language.
i18n.activate(document.documentElement.lang === 'en' ? 'en' : 'ar')

// Keep reset tokens and guest signatures on this history entry across reloads.
// Remove them from the address before any pixel can read the page URL.
const landing = new URL(location.href)
const tracking = /^\/orders\/\d+\/tracking$/.test(landing.pathname)
const fragment = tracking ? new URLSearchParams(landing.hash.slice(1)).get('sig') : null
const sig = landing.searchParams.get('sig') || fragment
const token = landing.searchParams.get('token')
if (sig || token) {
  landing.searchParams.delete('sig')
  landing.searchParams.delete('token')
  if (fragment) landing.hash = ''
  await router.navigate(landing.pathname + landing.search + landing.hash, { replace: true, state: { sig, token } })
  // Replacing the address leaves the original URL in Navigation Timing. Only
  // start trackers in a fresh document with the cleaned history entry.
  location.reload()
} else {
  if (!adminDocument) {
    initializeTracking()
    restoreShoppingActions()
  }
  const root = document.getElementById('root')!
  createRoot(root, {
    // An error screen stops the error before Sentry sees it, so every screen's error is reported here.
    onCaughtError: Sentry.reactErrorHandler(error => console.error(error)),
  }).render(
    <StrictMode>
      <Sentry.ErrorBoundary fallback={() => (
        <div className="flex flex-col items-center justify-center min-h-[50vh] gap-4 px-4 text-center">
          <p className="text-ink-dim">{i18n.t('Something went wrong')}</p>
          <button onClick={() => window.location.reload()} className="text-primary hover:underline">{i18n.t('Refresh Page')}</button>
        </div>
      )}>
        <HelmetProvider>
          <I18nProvider i18n={i18n}>
            <App />
          </I18nProvider>
        </HelmetProvider>
      </Sentry.ErrorBoundary>
    </StrictMode>,
  )
}
