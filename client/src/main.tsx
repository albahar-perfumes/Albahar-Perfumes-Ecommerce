import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HelmetProvider } from 'react-helmet-async'
import { I18nProvider } from '@lingui/react'
import { i18n } from '@lingui/core'
import * as Sentry from '@sentry/react'
// These styles override each other in this order.
import './components/shop/pages.css'
import './components/shop/library.css'
import './components/home-hero.css'
import './components/shop/catalogue.css'
import './components/home-departments.css'
import './components/home-oils.css'
import './pages/home.css'
import './pages/policy.css'
import './index.css'
import './lib/served.css'
import './components/navigation.css'
import './components/shop/purchase.css'
import './components/shop/checkout.css'
import './components/calculator/calculator.css'
import App from './App'
import { captureOrderSource } from './lib/orderSource'
import { initializeTracking } from './lib/trackers'
import { restoreShoppingActions } from './lib/events'
import { adminDocument, router } from './lib/routes'
import { startAdminApp } from './lib/adminApp'
import { loadCatalogue } from './lib/catalogues'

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

// Keep reset tokens and guest signatures on this history entry across reloads.
// Remove them from the address before any pixel can read the page URL.
const landing = new URL(location.href)
const tracking = /^\/orders\/\d+\/tracking$/.test(landing.pathname)
const fragment = tracking ? new URLSearchParams(landing.hash.slice(1)).get('sig') : null
const sig = landing.searchParams.get('sig') || fragment
const token = landing.searchParams.get('token')
// Other files import from the startup file, so an await outside a function here could make both wait for each other forever.
async function start() {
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
    // The initial HTML already resolved the saved preference and page language.
    const locale = document.documentElement.lang === 'en' ? 'en' : 'ar'
    try {
      await Promise.all(adminDocument ? [loadCatalogue('ar', true), loadCatalogue('en', true)] : [loadCatalogue(locale)])
    } catch (error) {
      // The admin's message in index.html appears when a script fails.
      document.querySelector('script[type=module][src]')?.dispatchEvent(new Event('error'))
      throw error
    }
    i18n.activate(locale)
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
}
void start()
