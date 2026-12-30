import { useLayoutEffect, useSyncExternalStore } from 'react'
import { Outlet, ScrollRestoration, useLocation, useMatch } from 'react-router-dom'
import { Helmet } from 'react-helmet-async'
import { Header } from './Header'
import { GiftContext, useShopDepartments } from './useShopDepartments'
import { useShopMenu } from './useShopMenu'
import { useSettings } from '../contexts/SettingsContext'
import { useAuth } from '../contexts/AuthContext'
import { useLocale } from '../contexts/LocaleContext'
import { Footer } from './Footer'
import { WhatsAppButton } from './WhatsAppButton'
import { BackToTop } from './BackToTop'
import { SeoFallback } from './Seo'
import { events, resumeTracking } from '../lib/events'
import { hasPendingSubmission, subscribeSubmissions } from '../lib/api/checkout'
import { canTrack, savedGrant } from '../lib/consent'
import { isStaffPreview, pageScreen } from '../lib/pageScreens'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'

export function Layout() {
  useLingui()
  const { locale } = useLocale()
  const { logoutFailed, otherTabsOpen } = useAuth()
  const { pathname, state, key, hash } = useLocation()
  const productPage = useMatch('/products/:slug')
  const retry = state?.retry
  const waitingForReview = useSyncExternalStore(subscribeSubmissions, hasPendingSubmission) && !!retry
  const path = pathname.toLowerCase().replace(/\/+$/, '')
  const admin = path === '/admin' || path.startsWith('/admin/')
  const editor = pageScreen.test(path) || path === '/admin/menu'
  const menu = useShopMenu(!admin)
  const { categories, departments, footer, requestGift, gift } = useShopDepartments(!admin, pathname === '/')
  const announcement = useSettings().settings?.announcement
  // AdminLayout has its own main element, so the skip link passes the sidebar.
  const Content = admin ? 'div' : 'main'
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
    <div id="store-top" className={`min-h-[100dvh] flex flex-col bg-bg${editor ? '' : ' storefront'}`}>
      <Helmet>
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      </Helmet>
      {!admin && <SeoFallback />}
      <a href="#main-content" tabIndex={0} onClick={event => {
        if (!admin) return
        // The link would add a history entry that the router did not create, so Back to it could not ask about unsaved changes.
        event.preventDefault()
        const main = document.getElementById('main-content')
        if (!main) return
        if (!isStaffPreview(path, hash)) {
          // AdminLayout explains why this area cannot always take focus.
          main.tabIndex = -1
          main.addEventListener('blur', () => main.removeAttribute('tabindex'), { once: true })
        }
        main.focus({ preventScroll: true })
        main.scrollIntoView({ behavior: 'instant' })
      }} className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:start-2 focus:z-50 focus:min-h-11 focus:px-4 focus:py-2 focus:bg-[var(--color-primary-button)] focus:text-white">
        {i18n.t('Skip to content')}
      </a>
      <p role="status" className={logoutFailed || otherTabsOpen ? 'bg-surface-raised text-ink text-center text-balance p-3 border-b border-border' : undefined}>
        {logoutFailed && i18n.t('Keep this page open. The last logout will finish when this device reconnects.')}
        {logoutFailed && otherTabsOpen && ' '}
        {otherTabsOpen && i18n.t('Close your other shop tabs to finish logging out.')}
      </p>
      {!admin && path !== '/cart' && path !== '/checkout' && announcement?.enabled && <div className="bg-surface text-center break-words">
        {announcement.link ? <a className="block p-3 underline" href={announcement.link}>{announcement[locale]}</a> : <p className="p-3">{announcement[locale]}</p>}
      </div>}
      {!admin && <Header key={key} home={pathname === '/'} departments={departments} menu={menu} onOpen={requestGift} />}
      <Content {...admin ? {} : { id: 'main-content', tabIndex: -1 }} className={`flex-1 bg-bg${admin ? ' flex flex-col' : ''}`}>
        <GiftContext.Provider value={gift}><Outlet context={categories ?? undefined} /></GiftContext.Provider>
        <ScrollRestoration />
      </Content>
      {!admin && <Footer footerRef={footer} departments={departments} waiting={categories === undefined} groups={menu?.footer} home={pathname === '/'} />}
      {!admin && pathname !== '/' && !productPage && <WhatsAppButton />}
      {!admin && pathname !== '/' && <BackToTop />}
    </div>
  )
}
