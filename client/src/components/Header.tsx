import { Link, useNavigate, useLocation } from 'react-router-dom'
import { useState, useMemo, useRef, useEffect } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { useCart } from '../contexts/CartContext'
import { useLocale } from '../contexts/LocaleContext'
import { useLingui } from '@lingui/react'
import { LocaleToggle } from './LocaleToggle'
import { ThemeToggle } from './ThemeToggle'
import { ConfirmDialog } from './ConfirmDialog'
import { ALBAHAR_BRAND } from '../lib/config'
import { ga4 } from '../lib/ga4'
import { getCategories } from '../lib/api'
import type { Category } from '../lib/types'
import { i18n } from '@lingui/core'
import { useSuggestions, SearchSuggestionsDropdown } from './SearchSuggestions'

function SearchIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
    </svg>
  )
}

function CartIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="9" cy="21" r="1"/>
      <circle cx="20" cy="21" r="1"/>
      <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>
    </svg>
  )
}

export function Header() {
  useLingui()
  const { locale } = useLocale()
  const { user, logout } = useAuth()
  const { items } = useCart()
  const navigate = useNavigate()
  const location = useLocation()
  const [confirmLogout, setConfirmLogout] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const mobileSearchRef = useRef<HTMLInputElement>(null)
  const blurTimeoutRef = useRef(0)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuToggleRef = useRef<HTMLButtonElement>(null)
  const { suggestions, loading, clear: clearSuggestions } = useSuggestions(searchQuery)

  const itemCount = items.reduce((sum, i) => sum + i.quantity, 0)

  function handleSearch(e: React.FormEvent) {
    e.preventDefault()
    if (searchQuery.trim()) {
      ga4.search(searchQuery.trim())
      navigate(`/products?q=${encodeURIComponent(searchQuery.trim())}`)
      setSearchQuery('')
      setSearchOpen(false)
      setMenuOpen(false)
    }
  }

  function handleSearchResult() {
    setSearchQuery('')
    setSearchOpen(false)
    setMenuOpen(false)
    clearSuggestions()
  }

  function closeSearch() {
    setSearchOpen(false)
    setSearchQuery('')
    clearSuggestions()
  }

  useEffect(() => {
    if (searchOpen) {
      searchInputRef.current?.focus()
    }
  }, [searchOpen])

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === '/' && !searchOpen && document.activeElement === document.body) {
        e.preventDefault()
        setSearchOpen(true)
      }
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [searchOpen])

  useEffect(() => () => clearTimeout(blurTimeoutRef.current), [])

  useEffect(() => {
    let wasMobile = window.innerWidth < 768
    function handleResize() {
      const nowMobile = window.innerWidth < 768
      if (wasMobile !== nowMobile) {
        setMenuOpen(false)
        setSearchOpen(false)
        setSearchQuery('')
        clearSuggestions()
        wasMobile = nowMobile
      }
    }
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [clearSuggestions])

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      const target = e.target as Node
      if (menuRef.current && !menuRef.current.contains(target) && !(menuToggleRef.current && menuToggleRef.current.contains(target))) {
        setMenuOpen(false)
      }
      if (searchOpen && searchInputRef.current && !searchInputRef.current.contains(target)) {
        const list = document.querySelector('[role="listbox"]')
        if (list && !list.contains(target)) {
          closeSearch()
        } else if (!list) {
          closeSearch()
        }
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [searchOpen, menuOpen])

  // Category links come from the live catalogue so the nav never points at a
  // category that no longer exists (e.g. perfume-oils before products are added).
  const [categories, setCategories] = useState<Category[]>([])
  useEffect(() => {
    const ac = new AbortController()
    getCategories(ac.signal).then((cats) => setCategories(cats ?? [])).catch((e) => {
      if (e?.name === 'AbortError') return
      console.error('Categories fetch failed', e)
    })
    return () => ac.abort()
  }, [])

  const navLinks = useMemo(() => [
    { to: '/', label: i18n.t('Home') },
    ...categories.filter((c) => c.slug !== 'services').map((c) => ({
      to: `/products?category_slug=${c.slug}`,
      label: locale === 'ar' ? c.name_ar : c.name_en,
    })),
    { to: '/services', label: i18n.t('Services') },
    { to: '/contact', label: i18n.t('Contact Us') },
  ], [locale, categories])

  const currentPath = location.pathname + location.search
  const isActive = (to: string) => to === '/' ? currentPath === '/' : currentPath.startsWith(to)

  return (
    <header className="sticky top-0 z-50 border-b border-border bg-nav-bg">
      <div className="max-w-8xl mx-auto px-4 h-16 flex items-center gap-2">
        <div className="flex items-center">
          <Link to="/" className="text-xl font-display font-normal tracking-tight shrink-0">
            {ALBAHAR_BRAND}
          </Link>

          <div className="hidden md:flex items-center ltr:ml-4 rtl:mr-4">
              <div className={`overflow-hidden transition-[max-width,opacity] duration-300 ease-in-out ${searchOpen ? 'max-w-xs sm:max-w-sm opacity-100 w-full' : 'max-w-0 opacity-0'}`}>
              <form onSubmit={handleSearch} className="relative w-full">
                <div className="absolute ltr:left-3 rtl:right-3 top-1/2 -translate-y-1/2 text-ink-dim pointer-events-none">
                  <SearchIcon />
                </div>
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onFocus={() => clearTimeout(blurTimeoutRef.current)}
                  onBlur={() => { blurTimeoutRef.current = setTimeout(closeSearch, 200) }}
                  onKeyDown={(e) => { if (e.key === 'Escape') closeSearch() }}
                  placeholder={i18n.t('Search products...')}
                  aria-label={i18n.t('Search products...')}
                  className="w-full ltr:pl-10 rtl:pr-10 ltr:pr-10 rtl:pl-10 py-2 border border-border rounded-md bg-surface text-ink text-sm focus:outline-none focus:border-primary transition-colors"
                />
                {searchQuery && (
                  <button type="button" onClick={() => { setSearchQuery(''); clearSuggestions() }} className="absolute ltr:right-3 rtl:left-3 top-1/2 -translate-y-1/2 text-ink-dim hover:text-ink transition-colors" aria-label={i18n.t('Clear')}>
                    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                  </button>
                )}
                <SearchSuggestionsDropdown suggestions={suggestions} loading={loading} visible={searchOpen && searchQuery.length >= 2} locale={locale} onSelect={handleSearchResult} anchorRef={searchInputRef} />
              </form>
            </div>
            {!searchOpen && (
              <button type="button" onClick={() => { clearTimeout(blurTimeoutRef.current); setSearchOpen(true) }} className="p-2 text-ink-dim hover:text-ink transition-colors shrink-0" aria-label={i18n.t('Search products...')} aria-expanded={searchOpen}>
                <SearchIcon />
              </button>
            )}
          </div>
        </div>

        <nav className="hidden md:flex items-center gap-3 flex-1 ltr:ml-10 rtl:mr-10 flex-nowrap overflow-x-auto overflow-y-visible">
          {navLinks.map((link) => (
            <Link key={link.to} to={link.to} className={`text-sm hover:text-primary transition-colors whitespace-nowrap ${isActive(link.to) ? 'text-primary font-medium' : ''}`} aria-current={isActive(link.to) ? 'page' : undefined}>{link.label}</Link>
          ))}
          <Link to="/cart" className="relative" aria-label={i18n.t('Cart')}>
            <CartIcon />
            {itemCount > 0 && (
              <span key={itemCount} className="absolute -top-[0.3rem] ltr:-right-2.5 rtl:-left-2.5 bg-primary text-white text-[10px] min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center font-bold leading-none animate-badge-pop">
                {itemCount > 99 ? '99+' : itemCount}
              </span>
            )}
          </Link>
          <div className="flex items-center gap-3 ltr:ml-auto rtl:mr-auto">
            {user ? (
              <>
                {user.role === 'admin' && (
                  <Link to="/admin" className="text-sm text-primary font-semibold hover:underline">{i18n.t('Admin')}</Link>
                )}
                <Link to={user.role === 'admin' ? '/admin' : '/profile'} className="text-sm hover:text-primary">{locale === 'ar' ? user.name_ar : user.name_en}</Link>
                <button type="button" onClick={() => setConfirmLogout(true)} className="text-sm text-destructive hover:underline">
                  {i18n.t('Logout')}
                </button>
              </>
            ) : (
              <Link to="/login" className="text-sm">{i18n.t('Login')}</Link>
            )}
            <LocaleToggle />
            <ThemeToggle />
          </div>
        </nav>

        <div className="flex md:hidden items-center gap-2 ltr:ml-auto rtl:mr-auto">
          <Link to="/cart" className="relative inline-flex items-center justify-center w-10 h-10 -m-1" aria-label={i18n.t('Cart')}>
            <CartIcon />
            {itemCount > 0 && (
              <span key={itemCount} className="absolute top-1 ltr:right-1 rtl:left-1 bg-primary text-white text-[10px] min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center font-bold leading-none animate-badge-pop">
                {itemCount > 99 ? '99+' : itemCount}
              </span>
            )}
          </Link>
          <button ref={menuToggleRef} type="button" onClick={() => setMenuOpen(!menuOpen)} className="inline-flex items-center justify-center w-10 h-10" aria-label={menuOpen ? i18n.t('Close menu') : i18n.t('Menu')} aria-expanded={menuOpen} aria-controls="mobile-nav">
            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              {menuOpen ? (
                <>
                  <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                </>
              ) : (
                <>
                  <line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/>
                </>
              )}
            </svg>
          </button>
        </div>
      </div>

      <div id="mobile-nav" ref={menuRef} className={`md:hidden grid transition-[grid-template-rows] duration-300 ease-out ${menuOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
        {/* Inner wrapper clips during the collapse animation and scrolls when the
            menu is taller than the viewport (small screens like 375x667). */}
        <div className="overflow-x-hidden overflow-y-auto overscroll-contain max-h-[calc(100dvh-64px)]">
          <div className="border-t border-border bg-nav-bg">
            <div className="px-4 py-3">
              <form onSubmit={handleSearch}>
                <div className="relative">
                  <div className="absolute ltr:left-3 rtl:right-3 top-1/2 -translate-y-1/2 text-ink-dim pointer-events-none">
                    <SearchIcon />
                  </div>
                  <input
                    ref={mobileSearchRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={i18n.t('Search products...')}
                    aria-label={i18n.t('Search products...')}
                    className="w-full ltr:pl-10 rtl:pr-10 ltr:pr-3 rtl:pl-3 py-2 border border-border rounded-md bg-surface text-ink text-base focus:outline-none focus:border-primary"
                  />
                <SearchSuggestionsDropdown suggestions={suggestions} loading={loading} visible={menuOpen && searchQuery.length >= 2} locale={locale} onSelect={handleSearchResult} anchorRef={mobileSearchRef} />
              </div>
            </form>
          </div>
          <nav className="px-4 pb-4 space-y-1 min-h-[50vh]">
            {navLinks.map((link) => (
              <Link key={link.to} to={link.to} onClick={() => setMenuOpen(false)} className="block py-4 px-3 text-sm font-medium hover:text-primary hover:bg-surface/80 rounded-md transition-colors">{link.label}</Link>
            ))}
            <hr className="border-border my-2" />
            {user ? (
              <>
                {user.role === 'admin' && (
                    <Link to="/admin" onClick={() => setMenuOpen(false)} className="block py-3 text-sm text-primary font-semibold">{i18n.t('Admin')}</Link>
                )}
                <Link to={user.role === 'admin' ? '/admin' : '/profile'} onClick={() => setMenuOpen(false)} className="block py-3 text-sm hover:text-primary">{locale === 'ar' ? user.name_ar : user.name_en}</Link>
                <button type="button" onClick={() => { setConfirmLogout(true); setMenuOpen(false) }} className="block py-3 text-sm text-destructive">{i18n.t('Logout')}</button>
              </>
            ) : (
              <Link to="/login" onClick={() => setMenuOpen(false)} className="block py-3 text-sm hover:text-primary">{i18n.t('Login')}</Link>
            )}
            <div className="flex items-center gap-3 pt-2">
              <LocaleToggle />
              <ThemeToggle />
            </div>
          </nav>
          </div>
        </div>
      </div>

      {confirmLogout && (
        <ConfirmDialog
          message={i18n.t('Are you sure you want to log out?')}
          onConfirm={() => { logout(); setConfirmLogout(false); navigate('/') }}
          onCancel={() => setConfirmLogout(false)}
        />
      )}
    </header>
  )
}
