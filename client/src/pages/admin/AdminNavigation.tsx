import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { useAuth } from '../../contexts/AuthContext'
import { LocaleToggle } from '../../components/LocaleToggle'
import { ThemeToggle } from '../../components/ThemeToggle'
import { AdminIcon, type AdminIconName } from './AdminIcon'
import { InstallApp } from './InstallApp'

export type AdminPage = { path: string; label: string }
export type AdminNav = { areas: (AdminPage & { icon: AdminIconName })[]; groups: { label: string; pages: AdminPage[] }[] }

/** Screens under an area keep its link marked. Discount codes share the offers area with Sales. */
function useCurrent() {
  const path = useLocation().pathname.toLowerCase().replace(/\/+$/, '')
  return (to: string) => path === to || (to !== '/admin' && path.startsWith(`${to}/`)) || (to === '/admin/sales' && path === '/admin/coupons')
    ? 'page' as const : undefined
}

export function AdminTools({ onLogout }: { onLogout: () => void }) {
  const { i18n } = useLingui()
  const { user } = useAuth()
  return <>
    {/* Shopper tracking is set up per document, so the shop needs a full page load. */}
    <a href="/">{i18n.t('View shop')}</a>
    <LocaleToggle /><ThemeToggle />
    {/* WebKit does not focus a clicked button, so the closed question would have nowhere to return focus. */}
    {user && <button type="button" className="min-h-11 cursor-pointer" onClick={event => { event.currentTarget.focus(); onLogout() }}>{i18n.t('Logout')}</button>}
  </>
}

export function AdminSidebar({ nav, onLogout }: { nav: AdminNav; onLogout: () => void }) {
  const { i18n } = useLingui()
  const current = useCurrent()
  return <aside className="admin-side">
    <strong>{i18n.t('Al Bahar Perfumes')}</strong>
    <nav aria-label={i18n.t('Admin pages')}>
      {nav.areas.map(({ path, label, icon }) => <Link key={path} to={path} aria-current={current(path)}><AdminIcon name={icon} size={21} />{label}</Link>)}
      {nav.groups.map(group => <section key={group.label}>
        <h2>{group.label}</h2>
        {group.pages.map(({ path, label }) => <Link key={path} to={path} aria-current={current(path)}>{label}</Link>)}
      </section>)}
    </nav>
    <div className="mt-3 pt-3 border-t border-white/25"><InstallApp /><AdminTools onLogout={onLogout} /></div>
  </aside>
}

export function AdminTabs({ areas }: Pick<AdminNav, 'areas'>) {
  const { i18n } = useLingui()
  const current = useCurrent()
  const bar = useRef<HTMLElement>(null)
  const shown = areas.length > 0
  useLayoutEffect(() => {
    const element = bar.current
    if (!element) return
    // The stylesheet keeps focused fields above this height, as it does for the shop's purchase bar.
    const { style } = document.documentElement
    const observer = new ResizeObserver(() => {
      style.setProperty('--purchase-height', getComputedStyle(element).position === 'sticky' ? `${element.offsetHeight}px` : '0px')
    })
    observer.observe(element)
    return () => {
      observer.disconnect()
      style.removeProperty('--purchase-height')
    }
  }, [shown])
  if (!shown) return null
  return <nav ref={bar} className="admin-tabs" aria-label={i18n.t('Main pages')}>
    {areas.map(({ path, label, icon }) => <Link key={path} to={path} aria-current={current(path)}><AdminIcon name={icon} size={21} />{label}</Link>)}
  </nav>
}

/** Phones have no sidebar. This menu holds the pages that have no tab. */
export function OtherPages({ nav, onLogout }: { nav: AdminNav; onLogout: () => void }) {
  const { i18n } = useLingui()
  const current = useCurrent()
  const { key } = useLocation()
  const [opened, setOpened] = useState<string>()
  const open = opened === key
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const close = () => setOpened(undefined)
  useEffect(() => {
    const element = dialog.current
    if (!open || !element) return
    element.showModal()
    heading.current?.focus()
    // The sidebar replaces this menu on a wider screen.
    const wide = matchMedia('(width >= 48rem)')
    const hide = () => setOpened(undefined)
    wide.addEventListener('change', hide)
    return () => {
      wide.removeEventListener('change', hide)
      element.close()
    }
  }, [open])
  const title = i18n.t('Other pages')
  return <>
    <button type="button" className="admin-more" aria-label={title} aria-haspopup="dialog" onClick={event => { event.currentTarget.focus(); setOpened(key) }}><AdminIcon name="menu" /></button>
    <dialog ref={dialog} className="admin-menu" aria-labelledby="admin-menu-title" onClose={event => { if (event.target === event.currentTarget && !event.currentTarget.open) close() }}>
      {open && <>
        <div className="flex items-center px-4 pt-2">
          <h2 ref={heading} id="admin-menu-title" tabIndex={-1} className="flex-1 min-w-0 outline-none">{title}</h2>
          <button type="button" className="admin-menu-close -me-2.5" aria-label={i18n.t('Close')} onClick={close}><AdminIcon name="close" /></button>
        </div>
        <nav aria-label={title} className="px-4">
          {nav.groups.map(group => <section key={group.label}>
            <h3 className="pt-3.5 pb-1.5 text-sm text-ink-muted font-semibold">{group.label}</h3>
            <div className="admin-menu-links">{group.pages.map(({ path, label }) => <Link key={path} to={path} aria-current={current(path)} onClick={close}>{label}</Link>)}</div>
          </section>)}
        </nav>
        <div className="admin-menu-links mt-6 px-4 pb-6">
          <InstallApp /><AdminTools onLogout={() => { close(); onLogout() }} />
        </div>
      </>}
    </dialog>
  </>
}
