import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HelmetProvider } from 'react-helmet-async'
import { I18nProvider } from '@lingui/react'
import { i18n } from '@lingui/core'
import { messages as arMessages } from './i18n/ar/messages'
import { messages as enMessages } from './i18n/en/messages'
import './index.css'
import App from './App'

i18n.load('ar', arMessages)
i18n.load('en', enMessages)
let storedLocale: 'ar' | 'en' = 'ar'
try {
  const raw = localStorage.getItem('locale')
  if (raw === 'en' || raw === 'ar') storedLocale = raw
} catch {  }
i18n.activate(storedLocale)

const root = document.getElementById('root')!

createRoot(root).render(
  <StrictMode>
    <HelmetProvider>
      <I18nProvider i18n={i18n}>
        <App />
      </I18nProvider>
    </HelmetProvider>
  </StrictMode>,
)
