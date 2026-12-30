import { Component, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { useLocale } from '../contexts/LocaleContext'
import type { MenuGroup } from '../../../server/lib/menu'
import { CookieConsent } from './CookieConsent'
import { LocaleToggle } from './LocaleToggle'
import { SocialIcons } from './SocialIcons'
import { SteadyBlock } from './SteadyBlock'
import { StoreIcon } from './StoreIcon'
import { StoreLink } from './StoreLink'
import type { ShopDepartments } from './useShopDepartments'
import { useCurrentMenuLink } from './useShopMenu'
import { WhatsAppButton } from './WhatsAppButton'

interface FooterProps {
  departments: ShopDepartments
  /** Until the list arrives or fails. */
  waiting: boolean
  groups?: MenuGroup[]
  home: boolean
  footerRef: React.RefObject<HTMLElement | null>
}

type DepartmentLinksProps = { departments: ShopDepartments; waiting: boolean; usual: string[]; allProducts: string; gifts: string }
type FooterPosition = { active: Element | null; visible: boolean }

// Read the scroll position just before inserting the links. The shopper may have left the footer.
class DepartmentLinks extends Component<DepartmentLinksProps, unknown, FooterPosition> {
  getSnapshotBeforeUpdate(previous: DepartmentLinksProps): FooterPosition | null {
    if (this.props.departments.length <= previous.departments.length || window.scrollY <= 0) return null
    if (document.documentElement.scrollHeight - window.innerHeight - window.scrollY > 1) return null
    const active = document.activeElement
    const box = active?.closest('footer') && active.getBoundingClientRect()
    const visible = !!box && box.top >= 0 && box.bottom <= window.innerHeight
    return { active, visible }
  }

  componentDidUpdate(_previous: DepartmentLinksProps, _state: unknown, position?: FooterPosition) {
    // A fragment target can receive focus in the same update as the new links.
    if (!position || position.active !== document.activeElement) return
    window.scrollTo(0, document.documentElement.scrollHeight)
    if (position.visible) position.active?.scrollIntoView({ block: 'nearest' })
  }

  render() {
    const { departments, waiting, usual, allProducts } = this.props
    const spare = usual.slice(departments.filter(d => d.slug !== 'gifts').length)
    return <SteadyBlock step={!waiting && spare.length > 0}><nav aria-labelledby="footer-shop-title">
      {departments.map(({ to, label }) => <StoreLink to={to} key={to}>{label}</StoreLink>)}
      {/* Hold the usual six departments' rows until the list arrives. A shorter or missing list leaves some of them spare. */}
      {spare.map(label => <span key={label} aria-hidden="true" className={`invisible min-h-[44px] min-w-[44px]${waiting ? '' : ' steady-spare'}`}>{label}</span>)}
      {/* Reserve the fallback's grid cell while Discovery loads near the viewport. */}
      {!departments.some(d => d.slug === 'gifts') && <span aria-hidden="true" className="invisible min-h-[44px] min-w-[44px]">{this.props.gifts}</span>}
      <StoreLink to="/products">{allProducts}</StoreLink>
    </nav></SteadyBlock>
  }
}

export function Footer({ departments, waiting, groups: published, home, footerRef }: FooterProps) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { key } = useLocation()
  const current = useCurrentMenuLink()
  // Don't replace the default links during keyboard navigation through the footer.
  const [focusedKey, setFocusedKey] = useState<string>()
  if (focusedKey && focusedKey !== key) setFocusedKey(undefined)
  const groups = focusedKey === key ? undefined : published
  const [shop, ...support] = groups?.filter(group => group.items.length) ?? []
  const links = (group: MenuGroup) => group.items.map((item, index) => <StoreLink key={index} to={item.url}
    aria-current={current(item.url) ? 'page' : undefined}>{item[locale]}</StoreLink>)
  return (
    <footer ref={footerRef} className={`store-footer relative mt-auto${home ? '' : ' shop-footer-with-floats'}`}
      onFocus={() => { if (!published) setFocusedKey(key) }}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget) && !e.relatedTarget?.closest('.cookie-strip')) setFocusedKey(undefined) }}>
      <div key={key} className="shop-footer-grid">
        <StoreLink to="/" className="shop-stamp">
          <img src="/g1/rider.webp" width="320" height="400" loading="lazy" alt={i18n.t('Al Bahar Perfumes')} />
        </StoreLink>
        <div className="shop-footer-departments">
          {groups ? shop && <>
            <h2 id="footer-shop-title">{shop[locale]}</h2>
            <nav aria-labelledby="footer-shop-title">{links(shop)}</nav>
          </> : <>
            <h2 id="footer-shop-title">{i18n.t('Shop')}</h2>
            <DepartmentLinks departments={departments} waiting={waiting} allProducts={i18n.t('All products')} gifts={i18n.t('Gifts')}
              usual={[i18n.t('Perfumes'), i18n.t('Oud oils'), i18n.t('Bakhoor'), i18n.t('Musk oils'), i18n.t('Rose oils'), '\u00a0']} />
          </>}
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
          {!groups && <>
            <StoreLink to="/products?saved=1">{i18n.t('Favourites')}</StoreLink>
            <StoreLink to="/#compare">{i18n.t('Compare oils')}</StoreLink>
            <StoreLink to="/contact">{i18n.t('Contact Us')}</StoreLink>
          </>}
          {home && <WhatsAppButton inline />}
        </div>
      </div>
      {support.map((group, index) => <nav className="shop-support" aria-label={group[locale]} key={index}>
        <h2 className="col-span-full self-center font-semibold">{group[locale]}</h2>{links(group)}
      </nav>)}
      <nav className="shop-support" aria-label={groups ? i18n.t('Cookie settings') : i18n.t('Support')}>
        {!groups && <>
          <StoreLink to="/services">{i18n.t('Services')}</StoreLink>
          <StoreLink to="/calculator" aria-current={current('/calculator') ? 'page' : undefined}>{i18n.t('Perfume calculator')}</StoreLink>
          <StoreLink to="/blog">{i18n.t('Blog')}</StoreLink>
          <StoreLink to="/nda-request">{i18n.t('NDA Request')}</StoreLink>
          <StoreLink to="/complaints">{i18n.t('Complaints')}</StoreLink>
          <StoreLink to="/terms">{i18n.t('Terms & Conditions')}</StoreLink>
          <StoreLink to="/terms#privacy">{i18n.t('Privacy policy')}</StoreLink>
        </>}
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
