import { useLayoutEffect, useSyncExternalStore } from 'react'
import { Outlet, ScrollRestoration, useLocation } from 'react-router-dom'
import { Helmet } from 'react-helmet-async'
import { Header } from './Header'
import { useSettings } from '../contexts/SettingsContext'
import { useLocale } from '../contexts/LocaleContext'
import { Footer } from './Footer'
import { WhatsAppButton } from './WhatsAppButton'
import { BackToTop } from './BackToTop'
import { events, resumeTracking } from '../lib/events'
import { hasPendingSubmission, subscribeSubmissions } from '../lib/api/checkout'
import { canTrack, savedGrant } from '../lib/consent'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'

export function Layout() {
  useLingui()
  const { locale } = useLocale()
  const { pathname, state } = useLocation()
  const retry = state?.retry
  const waitingForReview = useSyncExternalStore(subscribeSubmissions, hasPendingSubmission) && !!retry
  const admin = pathname.startsWith('/admin')
  const announcement = useSettings().settings?.announcement
  // A new route can start a fresh document before the shopper edits it.
  // PaymentReturn waits for confirmation and any open review instead.
  useLayoutEffect(() => {
    if (admin || pathname === '/payment/return' || waitingForReview) return
    if (retry && canTrack() && retry.grant && retry.grant === savedGrant()) {
      void events.purchase(retry.orderId, retry.sig)
    } else {
      resumeTracking()
    }
  }, [admin, pathname, retry, waitingForReview])
  return (
    <div className="min-h-[100dvh] flex flex-col bg-bg">
      <Helmet>
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      </Helmet>
      <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:px-4 focus:py-2 focus:bg-[var(--color-primary-button)] focus:text-white focus:rounded">
        {i18n.t('Skip to content')}
      </a>
      {!admin && announcement?.enabled && <div className="bg-surface text-center break-words">
        {announcement.link ? <a className="block p-3 underline" href={announcement.link}>{announcement[locale]}</a> : <p className="p-3">{announcement[locale]}</p>}
      </div>}
      <Header />
      <main id="main-content" className="flex-1 bg-bg">
        <Outlet />
        <ScrollRestoration />
      </main>
      <Footer />
      {!admin && <WhatsAppButton />}
      <BackToTop />
    </div>
  )
}
