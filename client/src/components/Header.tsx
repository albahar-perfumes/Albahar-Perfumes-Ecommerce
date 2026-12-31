import { useEffect, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { useAuth } from '../contexts/AuthContext'
import { useCart } from '../contexts/CartContext'
import { useLocale } from '../contexts/LocaleContext'
import { useSettings, type StoreSettings } from '../contexts/SettingsContext'
import { hasAdminNavigation } from '../lib/types'
import { ga4 } from '../lib/ga4'
import { ConfirmDialog } from './ConfirmDialog'
import { LocaleToggle } from './LocaleToggle'
import { SearchSuggestionsDropdown } from './SearchSuggestions'
import { StoreIcon } from './StoreIcon'
import { StoreLink } from './StoreLink'
import { ThemeToggle } from './ThemeToggle'
import { useMastheadScroll } from './useMastheadScroll'
import type { ShopDepartments } from './useShopDepartments'
import { useCurrentMenuLink } from './useShopMenu'
import type { MenuLink, MenuTree } from '../../../server/lib/menu'
import './navigation.css'

type Panel = 'menu' | 'search'

interface HeaderProps {
  home: boolean
  departments: ShopDepartments
  menu?: MenuTree
  onOpen: () => void
}

export function Header({ home, departments, menu: latestMenu, onOpen }: HeaderProps) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { settings } = useSettings()
  const { user, logout } = useAuth()
  const { items } = useCart()
  const { pathname, search } = useLocation()
  const current = useCurrentMenuLink()
  const navigate = useNavigate()
  const [confirmLogout, setConfirmLogout] = useState(false)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [menu, setMenu] = useState<MenuTree>()
  const [popular, setPopular] = useState<StoreSettings['popularSearches']>([])
  const [query, setQuery] = useState('')
  const header = useRef<HTMLElement>(null)
  const place = useMastheadScroll(header)
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const searchButton = useRef<HTMLButtonElement>(null)
  const count = items.reduce((sum, line) => sum + line.quantity, 0)
  const admin = !!user && hasAdminNavigation(user.role)
  const onAdminPage = pathname.toLowerCase().startsWith('/admin')

  function open(next: Panel, event: MouseEvent<HTMLButtonElement>) {
    // A collection or footer button can also open this same drawer.
    const active = document.activeElement
    opener.current = !event.isTrusted && active instanceof HTMLButtonElement ? active : event.currentTarget
    onOpen()
    switchPanel(next)
  }

  function dismiss() {
    dialog.current?.close()
    const trigger = opener.current
    trigger?.focus({ preventScroll: true })
    if (trigger?.closest('footer')) trigger.scrollIntoView({ block: 'nearest' })
    setPanel(null)
    setQuery('')
  }

  function switchPanel(next: Panel) {
    // Keep destinations stable until the shopper opens the panel again.
    if (next === 'menu') setMenu(latestMenu)
    else setPopular(settings?.popularSearches ?? [])
    setQuery('')
    setPanel(next)
  }

  useEffect(() => {
    if (!panel) return
    const element = dialog.current
    element?.showModal()
    if (element) element.scrollTop = 0
    const first = panel === 'search' ? input.current : element?.querySelector<HTMLElement>('nav a, nav button')
    first?.focus()
    // Navigation replaces this header. Only an explicit dismissal should restore its opener.
    return () => element?.close()
  }, [panel])

  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (e.key !== '/' || !(e.ctrlKey || e.metaKey) || e.altKey || document.activeElement !== document.body) return
      e.preventDefault()
      searchButton.current?.click()
    }
    document.addEventListener('keydown', shortcut)
    return () => document.removeEventListener('keydown', shortcut)
  }, [])

  const menuLink = (to: string, label: string, current = false, photo?: string, key = to) => (
    <StoreLink key={key} className="shop-menu-link" to={to} tabIndex={0} aria-current={current ? 'page' : undefined}>
      {photo && <img src={`/g1/nav-${photo}.webp`} width="56" height="48" loading="lazy" alt="" onError={e => { e.currentTarget.hidden = true }} />}
      <span>{label}</span><StoreIcon name="arrow" />
    </StoreLink>
  )
  function savedLink(item: MenuLink, index: number) {
    const department = departments.find(d => d.to === item.url)
    return menuLink(item.url, item[locale], current(item.url), department?.photo, `${index}:${item.url}`)
  }

  // Phones have no room for the calculator in the header, so their menu always offers it.
  const calculatorListed = menu && [...menu.header, ...menu.mega].some(group => group.items.some(item => item.url === '/calculator'))

  // The real header stays mounted for focus return. The modal owns its desktop controls.
  const masthead = (inside: boolean) => (
      <div className="shop-masthead-row">
        <div className="shop-tools">
          <button type="button" id={inside ? undefined : 'store-menu'} aria-label={i18n.t('Menu')} aria-haspopup="dialog" aria-expanded={panel === 'menu'} aria-controls="store-drawer"
            onClick={e => !inside ? open('menu', e) : panel === 'menu' ? dismiss() : switchPanel('menu')}>
            <StoreIcon name="menu" /><span>{i18n.t('Menu')}</span>
          </button>
          <button type="button" id={inside ? undefined : 'store-search'} ref={inside ? undefined : searchButton} aria-label={i18n.t('Search products...')} aria-keyshortcuts={inside ? undefined : 'Control+/ Meta+/'} aria-haspopup="dialog" aria-expanded={panel === 'search'} aria-controls="store-drawer"
            onClick={e => !inside ? open('search', e) : panel === 'search' ? dismiss() : switchPanel('search')}>
            <StoreIcon name="search" /><span>{i18n.t('Search')}</span>
          </button>
          <StoreLink className="shop-calculator" tabIndex={0} to="/calculator" aria-label={i18n.t('Calculator')} aria-current={pathname === '/calculator' ? 'page' : undefined}>
            <StoreIcon name="calculator" /><span>{i18n.t('Calculator')}</span>
          </StoreLink>
        </div>
        <StoreLink to="/" tabIndex={0} className="shop-wordmark" aria-current={home ? 'page' : undefined}>
          <img src="/g1/crest.png" width="176" height="220" alt="" /><span>{i18n.t('AlBahar Perfumes')}</span>
        </StoreLink>
        <div className="shop-tools shop-tools-end">
          <LocaleToggle />
          <StoreLink className="shop-favourites" tabIndex={0} to="/products?saved=1" aria-label={i18n.t('Favourites')}><StoreIcon name="heart" /></StoreLink>
          <StoreLink className="shop-bag" tabIndex={0} to="/cart" aria-label={i18n.t('Cart')} aria-describedby={count ? inside ? 'drawer-cart-count' : 'cart-count' : undefined}><StoreIcon name="bag" />
            {count > 0 && <span className="shop-bag-count" id={inside ? 'drawer-cart-count' : 'cart-count'}>{count > 99 ? '99+' : count.toLocaleString(locale)}</span>}
          </StoreLink>
        </div>
      </div>
  )
  return <>
    <header ref={header} data-place={place} className={`shop-masthead${home ? ' shop-masthead-home' : ''}`}>
      {masthead(false)}
      <dialog ref={dialog} id="store-drawer" className="shop-drawer" aria-labelledby="store-drawer-title" onCancel={e => { e.preventDefault(); dismiss() }}
        onClick={e => { if (e.target === e.currentTarget) dismiss() }}>
        {panel && <div className="shop-drawer-content">
          {masthead(true)}
          <div className="shop-drawer-heading">
            <h2 id="store-drawer-title">{panel === 'menu' ? menu?.header[0][locale] ?? i18n.t('Departments') : i18n.t('Search')}</h2>
            <button className="shop-switch" type="button" aria-label={panel === 'menu' ? i18n.t('Search') : i18n.t('Menu')}
              onClick={() => switchPanel(panel === 'menu' ? 'search' : 'menu')}><StoreIcon name={panel === 'menu' ? 'search' : 'menu'} /></button>
            <button type="button" aria-label={i18n.t('Close')} onClick={dismiss}><StoreIcon name="close" /></button>
          </div>
          {panel === 'menu' ? <nav className="shop-drawer-body" aria-labelledby="store-drawer-title">
            {menu && <div className="shop-columns">{menu.mega.map((group, i) => group.items.length > 0 && <section key={i}>
              <h3>{group[locale]}</h3>
              {group.items.map(savedLink)}
            </section>)}</div>}
            <div className="shop-menu-tools">
              <div className="shop-shortcuts">
                {menu ? menu.header[0].items.map(savedLink) : <>
                  {menuLink('/products', i18n.t('All products'), pathname === '/products' && !search)}
                  {menuLink('/#compare', i18n.t('Compare oils'))}
                  {menuLink('/products?saved=1', i18n.t('Favourites'), current('/products?saved=1'))}
                  {menuLink('/', i18n.t('Home'), home)}
                  {menuLink('/services', i18n.t('Services'), pathname === '/services')}
                  {menuLink('/contact', i18n.t('Contact Us'), pathname === '/contact')}
                </>}
                {!calculatorListed && menuLink('/calculator', i18n.t('Perfume calculator'), pathname === '/calculator')}
              </div>
              <div className="shop-preferences">
                {admin && menuLink('/admin', i18n.t('Admin'), pathname.startsWith('/admin'))}
                {user ? <>
                  {menuLink('/profile', (locale === 'ar' ? user.name_ar : user.name_en) || i18n.t('My Profile'), pathname === '/profile')}
                  <button type="button" className="shop-menu-link" onClick={() => { dismiss(); setConfirmLogout(true) }}>{onAdminPage ? i18n.t('Logout') : i18n.t('Log Out')}</button>
                </> : menuLink('/login', onAdminPage ? i18n.t('Login') : i18n.t('Log In'), pathname === '/login')}
                <LocaleToggle /><ThemeToggle />
              </div>
            </div>
            {/* Append live rows so a late response never changes the target under a finger. */}
            {!menu && <div className="shop-columns">{departments.map(({ to, label, photo }) => menuLink(to, label, current(to), photo))}</div>}
          </nav> : <div className="shop-drawer-body shop-search-body">
            <form role="search" onSubmit={e => {
              e.preventDefault()
              const term = query.trim()
              if (!term) return
              const url = `/products?q=${encodeURIComponent(term)}`
              if (onAdminPage) { window.location.href = url; return }
              ga4.search(term)
              navigate(url)
            }}>
              <div className="shop-search-field">
                <button type="submit" aria-label={i18n.t('Search')}><StoreIcon name="search" /></button>
                <input ref={input} role="combobox" aria-autocomplete="list" aria-expanded={false} dir="auto" value={query} onChange={e => setQuery(e.target.value)} autoComplete="off" maxLength={120}
                  placeholder={i18n.t('Name, note or size')} aria-label={i18n.t('Search products...')} />
                {query && <button type="button" aria-label={i18n.t('Clear')} onClick={() => { setQuery(''); input.current?.focus() }}><StoreIcon name="close" /></button>}
              </div>
              <SearchSuggestionsDropdown query={query} locale={locale} onSelect={dismiss} anchorRef={input} inline />
            </form>
            {!query.trim() && <div className="shop-search-start">
              {popular.length > 0 && <section>
                <h3>{i18n.t('Popular searches')}</h3>
                <div className="shop-terms">{popular.map((term, index) => <StoreLink key={index} tabIndex={0} to={`/products?q=${encodeURIComponent(term[locale])}`}>
                  <bdi>{term[locale]}</bdi>
                </StoreLink>)}</div>
              </section>}
              {departments.length > 0 && <section>
                <h3>{i18n.t('Departments')}</h3>
                <div className="shop-search-links">{departments.map(({ to, label, photo }) => menuLink(to, label, false, photo))}</div>
              </section>}
            </div>}
          </div>}
        </div>}
      </dialog>
    </header>
    {confirmLogout && <ConfirmDialog message={i18n.t('Are you sure you want to log out?')}
      onCancel={() => setConfirmLogout(false)} onConfirm={async () => {
        setConfirmLogout(false)
        await logout()
        // AdminLayout handles the signed-out session and replaces its history entry.
        if (!onAdminPage) navigate('/')
      }} />}
  </>
}
