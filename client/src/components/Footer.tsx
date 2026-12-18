import { Link } from 'react-router-dom'
import { SocialIcons } from './SocialIcons'
import { CookieConsent } from './CookieConsent'
import { useLingui } from '@lingui/react'
import { ALBAHAR_BRAND } from '../lib/config'
import { i18n } from '@lingui/core'

export function Footer() {
  useLingui()
  return (
    <footer className="store-footer relative border-t border-border mt-auto bg-nav-bg">
      <div className="max-w-7xl mx-auto px-4 py-12 sm:py-20">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8 min-w-0 [overflow-wrap:anywhere]">
          <div>
            <picture>
              <source srcSet="/imgs/footer-logo.webp?w=240" type="image/webp" />
              <img src="/imgs/footer-logo.png" alt={ALBAHAR_BRAND} className="h-12 w-auto max-w-[120px] mb-4" loading="lazy" width="1069" height="1056" />
            </picture>
            <p className="text-sm text-ink-muted leading-relaxed break-words">
              {i18n.t('We blend traditional Kuwaiti elegance with modern fragrances. Discover timeless scents and enjoy premium perfume and compliance services.')}
            </p>
          </div>
          <div>
            <h3 className="font-semibold font-display mb-4">{i18n.t('Location')}</h3>
            <p className="text-sm text-ink-muted leading-relaxed break-words">
              {i18n.t('Kuwait City, Al-Qibla, Al-Mubarakiya, Block 7, Abdulla Al Salem Street, Commercial Building 96 (Al-Hafeez Building), Ground Floor, Shop 2, Address Automated Number 20746184')}
            </p>
          </div>
          <div>
            <h3 className="font-semibold font-display mb-4">{i18n.t('Follow Us')}</h3>
            <SocialIcons size="sm" />
          </div>
          <div>
            <h3 className="font-semibold font-display mb-4">{i18n.t('Support')}</h3>
            <ul className="text-sm text-ink-muted">
              <li><Link to="/complaints" className="inline-block py-1.5 hover:text-primary">{i18n.t('Complaints')}</Link></li>
              <li><Link to="/contact" className="inline-block py-1.5 hover:text-primary">{i18n.t('Contact Us')}</Link></li>
              <li><Link to="/terms" className="inline-block py-1.5 hover:text-primary">{i18n.t('Terms & Conditions')}</Link></li>
              <li><Link to="/terms#privacy" className="inline-flex items-center min-h-11 hover:text-primary-text">{i18n.t('Privacy policy')}</Link></li>
              <li><CookieConsent /></li>
              <li><Link to="/blog" className="inline-block py-1.5 hover:text-primary">{i18n.t('Blog')}</Link></li>
              <li><Link to="/nda-request" className="inline-block py-1.5 hover:text-primary">{i18n.t('NDA Request')}</Link></li>
            </ul>
          </div>
        </div>
        <div className="border-t border-border mt-8 pt-8 text-center text-sm text-ink-dim">
          &copy; {new Date().getFullYear()} {ALBAHAR_BRAND} — {i18n.t('All rights reserved')}
        </div>
      </div>
    </footer>
  )
}
