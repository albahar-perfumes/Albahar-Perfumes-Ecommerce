import { useEffect, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { useAuth } from '../contexts/AuthContext'
import { useCart } from '../contexts/CartContext'
import { useLocale } from '../contexts/LocaleContext'
import { hasAdminNavigation } from '../lib/types'
import { ga4 } from '../lib/ga4'
import { ConfirmDialog } from './ConfirmDialog'
import { LocaleToggle } from './LocaleToggle'
import { SearchSuggestionsDropdown } from './SearchSuggestions'
import { StoreIcon } from './StoreIcon'
import { StoreLink } from './StoreLink'
import { ThemeToggle } from './ThemeToggle'
import type { ShopDepartments } from './useShopDepartments'
import type { MenuLink, MenuTree } from '../../../server/lib/menu'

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
  const { user, logout } = useAuth()
  const { items } = useCart()
  const { pathname, search, hash } = useLocation()
  const navigate = useNavigate()
  const [confirmLogout, setConfirmLogout] = useState(false)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [menu, setMenu] = useState<MenuTree>()
  const [query, setQuery] = useState('')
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
    // A late menu response must not replace a focused link in the open drawer.
    setMenu(latestMenu)
    setPanel(next)
  }

  function dismiss() {
    dialog.current?.close()
    const trigger = opener.current
    trigger?.focus({ preventScroll: true })
    if (trigger?.closest('footer')) trigger.scrollIntoView({ block: 'nearest' })
    setPanel(null)
    setQuery('')
  }

  useEffect(() => {
    if (!panel) return
    const element = dialog.current
    element?.showModal()
    if (panel === 'search') input.current?.focus({ preventScroll: true })
    // Navigation replaces this header. Only an explicit dismissal should restore its opener.
    return () => element?.close()
  }, [panel])

  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || document.activeElement !== document.body) return
      e.preventDefault()
      searchButton.current?.click()
    }
    document.addEventListener('keydown', shortcut)
    return () => document.removeEventListener('keydown', shortcut)
  }, [])

  const selected = new URLSearchParams(search)
  const menuLink = (to: string, label: string, current = false, photo?: string, key = to) => (
    <StoreLink key={key} className="shop-menu-link" to={to} aria-current={current ? 'page' : undefined}>
      {photo && <img src={`/g1/nav-${photo}.webp`} width="56" height="48" loading="lazy" alt="" />}
      <span>{label}</span><StoreIcon name="arrow" />
    </StoreLink>
  )
  function savedLink(item: MenuLink, index: number) {
    const department = departments.find(d => d.to === item.url)
    const current = item.url === pathname + search + hash || (pathname === '/products' && (
      (department && selected.get('category_slug') === department.slug) || (item.url === '/products?saved=1' && selected.get('saved') === '1')))
    return menuLink(item.url, item[locale], current, department?.photo, `${index}:${item.url}`)
  }

  return <>
    <header className={`shop-masthead${home ? ' shop-masthead-home' : ''}`}>
      <div className="shop-masthead-row">
        <div className="shop-tools">
          <button type="button" id="store-menu" aria-label={i18n.t('Menu')} aria-haspopup="dialog" aria-expanded={panel === 'menu'} aria-controls="store-drawer" onClick={e => open('menu', e)}>
            <StoreIcon name="menu" /><span>{i18n.t('Menu')}</span>
          </button>
          <button type="button" id="store-search" ref={searchButton} aria-label={i18n.t('Search products...')} aria-haspopup="dialog" aria-expanded={panel === 'search'} aria-controls="store-drawer" onClick={e => open('search', e)}>
            <StoreIcon name="search" /><span>{i18n.t('Search')}</span>
          </button>
        </div>
        <StoreLink to="/" className="shop-wordmark" aria-current={home ? 'page' : undefined}>
          <img src="/g1/crest.png" width="176" height="220" alt="" /><span>{i18n.t('Al Bahar Perfumes')}</span>
        </StoreLink>
        <div className="shop-tools shop-tools-end">
          <LocaleToggle />
          <StoreLink className="shop-favourites" to="/products?saved=1" aria-label={i18n.t('Favourites')}><StoreIcon name="heart" /></StoreLink>
          <StoreLink className="shop-bag" to="/cart" aria-label={i18n.t('Cart')} aria-describedby={count ? 'cart-count' : undefined}><StoreIcon name="bag" />
            {count > 0 && <span className="shop-bag-count" id="cart-count">{count > 99 ? '99+' : count.toLocaleString(locale)}</span>}
          </StoreLink>
        </div>
      </div>
      <dialog ref={dialog} id="store-drawer" className="shop-drawer" aria-labelledby="store-drawer-title" onCancel={e => { e.preventDefault(); dismiss() }}
        onClick={e => { if (e.target === e.currentTarget) dismiss() }}>
        {panel && <div className="shop-drawer-content">
          <div className="shop-drawer-heading">
            <h2 id="store-drawer-title">{panel === 'menu' ? menu?.header[0][locale] ?? i18n.t('Departments') : i18n.t('Search')}</h2>
            <button type="button" aria-label={i18n.t('Close')} onClick={dismiss}><StoreIcon name="close" /></button>
          </div>
          {panel === 'menu' ? <nav className="shop-drawer-body" aria-labelledby="store-drawer-title">
            {menu ? menu.header[0].items.map(savedLink) : <>
              {menuLink('/products', i18n.t('All products'), pathname === '/products' && !search)}
              {menuLink('/#compare', i18n.t('Compare oils'))}
              {menuLink('/products?saved=1', i18n.t('Favourites'), pathname === '/products' && selected.get('saved') === '1')}
              {menuLink('/', i18n.t('Home'), home)}
              {menuLink('/services', i18n.t('Services'), pathname === '/services')}
              {menuLink('/contact', i18n.t('Contact Us'), pathname === '/contact')}
            </>}
            {admin && menuLink('/admin', i18n.t('Admin'), pathname.startsWith('/admin'))}
            {user ? <>
              {menuLink('/profile', (locale === 'ar' ? user.name_ar : user.name_en) || i18n.t('My Profile'), pathname === '/profile')}
              <button type="button" className="shop-menu-link" onClick={() => { dismiss(); setConfirmLogout(true) }}>{i18n.t('Logout')}</button>
            </> : menuLink('/login', i18n.t('Login'), pathname === '/login')}
            <div className="shop-preferences"><LocaleToggle /><ThemeToggle /></div>
            {/* Append live rows so a late response never changes the target under a finger. */}
            {menu ? menu.mega.map((group, i) => group.items.length > 0 && <section key={i} className="mt-6">
              <h3 className="font-semibold">{group[locale]}</h3>
              {group.items.map(savedLink)}
            </section>) : departments.map(({ to, label, slug, photo }) => menuLink(to, label, pathname === '/products' && selected.get('category_slug') === slug, photo))}
          </nav> : <div className="shop-drawer-body">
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
            {!query.trim() && <><p className="shop-search-status">{i18n.t('Search in Arabic or English')}</p>
              {departments.map(({ to, label, photo }) => menuLink(to, label, false, photo))}</>}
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
