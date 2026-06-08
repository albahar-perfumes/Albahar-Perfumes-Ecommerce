import { Outlet, ScrollRestoration } from 'react-router-dom'
import { Header } from './Header'
import { Footer } from './Footer'
import { WhatsAppButton } from './WhatsAppButton'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'

export function Layout() {
  useLingui()
  return (
    <div className="min-h-screen flex flex-col bg-bg">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:px-4 focus:py-2 focus:bg-primary focus:text-white focus:rounded">
        {i18n.t('Skip to content')}
      </a>
      <Header />
      <main id="main-content" className="flex-1 bg-bg">
        <Outlet />
        <ScrollRestoration />
      </main>
      <Footer />
      <WhatsAppButton />
    </div>
  )
}
