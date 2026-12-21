import { useLingui } from '@lingui/react'
import { CookieConsent } from './CookieConsent'
import { LocaleToggle } from './LocaleToggle'
import { SocialIcons } from './SocialIcons'
import { StoreIcon } from './StoreIcon'
import { StoreLink } from './StoreLink'
import type { ShopDepartments } from './useShopDepartments'
import { WhatsAppButton } from './WhatsAppButton'

interface FooterProps {
  departments: ShopDepartments
  home: boolean
  footerRef: React.RefObject<HTMLElement | null>
}

export function Footer({ departments, home, footerRef }: FooterProps) {
  const { i18n } = useLingui()
  return (
    <footer ref={footerRef} className={`store-footer relative mt-auto${home ? '' : ' shop-footer-with-floats'}`}>
      <div className="shop-footer-grid">
        <StoreLink to="/" className="shop-stamp">
          <img src="/g1/rider.webp" width="320" height="400" loading="lazy" alt={i18n.t('Al Bahar Perfumes')} />
        </StoreLink>
        <div className="shop-footer-departments">
          <h2 id="footer-shop-title">{i18n.t('Shop')}</h2>
          <nav aria-labelledby="footer-shop-title">
            {departments.map(({ to, label }) => <StoreLink to={to} key={to}>{label}</StoreLink>)}
            <StoreLink to="/products">{i18n.t('All products')}</StoreLink>
          </nav>
        </div>
        <div className="shop-visit">
          <h2>{i18n.t('Visit Al-Mubarakiya')}</h2>
          <address>{i18n.t('Kuwait City, Al-Qibla, Al-Mubarakiya, Block 7, Abdulla Al Salem Street, Commercial Building 96 (Al-Hafeez Building), Ground Floor, Shop 2, Address Automated Number 20746184')}</address>
          <SocialIcons size="sm" />
        </div>
        <div className="shop-utilities">
          <button type="button" aria-haspopup="dialog" aria-controls="store-drawer" onClick={e => {
            e.currentTarget.focus({ preventScroll: true })
            document.getElementById('store-search')?.click()
          }}>{i18n.t('Find a fragrance')}</button>
          <StoreLink to="/products?saved=1">{i18n.t('Favourites')}</StoreLink>
          <StoreLink to="/#compare">{i18n.t('Compare oils')}</StoreLink>
          <StoreLink to="/contact">{i18n.t('Contact Us')}</StoreLink>
          {home && <WhatsAppButton inline />}
        </div>
      </div>
      <nav className="shop-support" aria-label={i18n.t('Support')}>
        <StoreLink to="/services">{i18n.t('Services')}</StoreLink>
        <StoreLink to="/blog">{i18n.t('Blog')}</StoreLink>
        <StoreLink to="/nda-request">{i18n.t('NDA Request')}</StoreLink>
        <StoreLink to="/complaints">{i18n.t('Complaints')}</StoreLink>
        <StoreLink to="/terms">{i18n.t('Terms & Conditions')}</StoreLink>
        <StoreLink to="/terms#privacy">{i18n.t('Privacy policy')}</StoreLink>
        <CookieConsent />
      </nav>
      <div className="shop-footline">
        <span>© {new Date().getFullYear()} {i18n.t('Al Bahar Perfumes')}</span>
        <span>{i18n.t('Kuwait · KWD')}</span>
        <LocaleToggle compact />
        <a href="#store-top" aria-label={i18n.t('Back to top')} onClick={event => {
          if (event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) return
          event.preventDefault()
          document.getElementById('store-menu')?.focus({ preventScroll: true })
          window.scrollTo(0, 0)
        }}><StoreIcon name="up" /></a>
      </div>
    </footer>
  )
}
