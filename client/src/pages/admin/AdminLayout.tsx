import { Outlet, useLocation, useMatches, useNavigate, Navigate } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'
import { useLocale } from '../../contexts/LocaleContext'
import { can, hasAdminNavigation, type Permission } from '../../lib/types'
import { useLingui } from '@lingui/react'
import { useEffect, useState, type ReactNode } from 'react'
import { fetchApi } from '../../lib/api/core'
import type { User } from '../../lib/types'
import { useAdminFetch } from '../../hooks/useAdminFetch'
import { LoginPage } from '../LoginPage'
import { isInstalledApp } from '../../lib/adminApp'
import { linkedOrder, NotificationWaiting, onNotificationOpened, updatePushLocale } from '../../lib/adminPush'
import { AdminNotice } from './AdminNotice'
import { AdminSidebar, AdminTabs, AdminTools, OtherPages, type AdminNav } from './AdminNavigation'
import { useLogout } from './useLogout'
import { CookieConsent } from '../../components/CookieConsent'
import { isStaffPreview, pageScreen } from '../../lib/pageScreens'
import './admin.css'

function RefreshLegacyProfile() {
  const { updateUser } = useAuth()
  const { i18n } = useLingui()
  const { data, error } = useAdminFetch(signal => fetchApi<User>('/auth/me', undefined, signal))
  useEffect(() => { if (data) updateUser(data) }, [data, updateUser])
  return error ? <Navigate to="/login" replace /> : <p role="status">{i18n.t('Loading...')}</p>
}

export function AdminLayout() {
  const navigate = useNavigate()
  const { pathname, search, state } = useLocation()
  const { user } = useAuth()
  // The last notification that staff tapped. A tap never leaves the open screen, because staff can lose what they entered there.
  const [waiting, setWaiting] = useState<{ id: string; order: number }>()
  useEffect(() => onNotificationOpened(path => {
    const order = linkedOrder(new URL(path, location.origin).searchParams.get('order'))
    if (order) setWaiting({ id: crypto.randomUUID(), order })
  }), [])
  // A screen with unsaved changes can keep staff there after they press the button, so the notification waits until its address opens.
  if (waiting && state?.notification === waiting.id) setWaiting(undefined)
  const [lastUser, setLastUser] = useState(user?.id)
  if (user && user.id !== lastUser) {
    setLastUser(user.id)
    if (lastUser !== undefined) setWaiting(undefined)
  }
  const offered = can(user, 'view_orders') ? waiting : undefined
  function openNotification() {
    if (!offered) return
    // Orders opens it without starting again, so the products of a manual order and a shown failure stay.
    const here = pathname.toLowerCase().replace(/\/+$/, '') === '/admin/orders'
    const params = new URLSearchParams(here ? search : '')
    params.set('order', String(offered.order))
    void navigate(`/admin/orders?${params}`, { replace: here, state: { notification: offered.id } })
  }
  const { locale } = useLocale()
  const notified = can(user, 'view_orders') && user?.id
  useEffect(() => {
    if (!notified) return
    const ac = new AbortController()
    updatePushLocale(locale, ac.signal).catch(() => { /* The next visit tries again. */ })
    return () => ac.abort()
  }, [notified, locale])
  return <NotificationWaiting value={!!offered}>
    <AdminNotice waiting={offered?.id} openNotification={openNotification} />
    <AdminContent />
  </NotificationWaiting>
}

/** After login, staff return to the order or the wallet alert that a notification named. Other screens start at the beginning, as before. */
function loginAddress(path: string, search: string) {
  if (path === '/admin' && new URLSearchParams(search).get('alert') === 'wallet') return '/login?redirect=%2Fadmin'
  const order = path === '/admin/orders' ? linkedOrder(new URLSearchParams(search).get('order')) : undefined
  return order ? `/login?redirect=${encodeURIComponent(`/admin/orders?order=${order}`)}` : '/login'
}

/** Only the skip link in a staff preview focuses this area. Elsewhere, WebKit would focus it when staff click a button, so a form could not tell that focus was lost. */
function useMain() {
  const { pathname, hash } = useLocation()
  return { id: 'main-content', tabIndex: isStaffPreview(pathname.toLowerCase().replace(/\/+$/, ''), hash) ? -1 : undefined }
}

function AdminContent() {
  const main = useMain()
  const { user, requestedLogout, logoutPending, logoutFailed, otherTabsOpen } = useAuth()
  const { i18n } = useLingui()
  const { pathname, hash, search } = useLocation()
  const missing = useMatches().some(match => match.id === 'admin-missing')
  const path = pathname.toLowerCase().replace(/\/+$/, '')
  const preview = isStaffPreview(path, hash)
  // The shop's login page is outside the installed app, so staff sign in here.
  const installed = isInstalledApp()
  // The shop cannot load offline. Keep the login form here so a delayed logout cannot interrupt the next login.
  const [stay, setStay] = useState(false)
  if (logoutFailed && !stay) setStay(true)
  const logout = useLogout()
  const denied = <p role="alert">{i18n.t('You do not have access to this page. Ask the owner for permission.')}</p>

  if (!user && (installed || stay || (preview && !requestedLogout))) return <PlainPage><LoginPage staffPreview /></PlainPage>
  // Leaving before the server answers could end on a browser error page, which cannot finish the logout.
  if (!user && logoutPending) return null
  if (!user) return <Navigate to={requestedLogout ? '/' : loginAddress(path, search)} replace state={requestedLogout && otherTabsOpen ? { otherTabsOpen } : undefined} />
  if (requestedLogout) return null
  if ((preview || installed) && !hasAdminNavigation(user.role)) return <PlainPage>{denied}</PlainPage>
  if (!hasAdminNavigation(user.role)) return <Navigate to="/" replace />
  if (user.role !== 'staff' && user.role !== 'owner') return <RefreshLegacyProfile />

  const allowed = <T extends { any: Permission[] }>(pages: T[]) => pages.filter(page => page.any.some(permission => can(user, permission)))
  const areas = allowed<AdminNav['areas'][number] & { any: Permission[] }>([
    { path: '/admin', icon: 'today', label: i18n.t('Today'), any: ['view_orders'] },
    { path: '/admin/orders', icon: 'orders', label: i18n.t('Orders'), any: ['view_orders', 'create_manual_orders'] },
    { path: '/admin/products', icon: 'stock', label: i18n.t('Stock'), any: ['edit_products_and_stock', 'edit_wholesale_prices'] },
    { path: '/admin/customers', icon: 'customers', label: i18n.t('Customers'), any: ['view_orders'] },
    { path: '/admin/sales', icon: 'offers', label: i18n.t('Offers'), any: ['manage_sales_and_discount_codes'] },
  ])
  const content: Permission[] = ['manage_pages_and_content']
  const groups: { label: string; pages: { path: string; label: string; any: Permission[] }[] }[] = [
    { label: i18n.t('Shop'), pages: [
      { path: '/admin/categories', label: i18n.t('Categories'), any: ['edit_products_and_stock'] },
      { path: '/admin/documents', label: i18n.t({ id: 'admin.documents', message: 'Product documents' }), any: ['manage_documents_and_library'] },
      { path: '/admin/library', label: i18n.t('Library books'), any: ['manage_documents_and_library'] },
      { path: '/admin/reviews', label: i18n.t('Reviews'), any: ['manage_reviews'] },
    ] },
    { label: i18n.t('Content'), pages: [
      { path: '/admin/homepage', label: i18n.t('Homepage editor'), any: content },
      { path: '/admin/pages', label: i18n.t('Pages'), any: content },
      { path: '/admin/menu', label: i18n.t('Menu editor'), any: content },
      { path: '/admin/blog', label: i18n.t('Blog'), any: content },
      { path: '/admin/instagram', label: i18n.t('Instagram Feed'), any: content },
    ] },
    { label: i18n.t('Reports'), pages: [
      { path: '/admin/order-source-report', label: i18n.t('Order source report'), any: ['view_orders'] },
      { path: '/admin/partners', label: i18n.t('Partners'), any: ['manage_sales_and_discount_codes'] },
      { path: '/admin/partner-report', label: i18n.t('Partner report'), any: ['view_partner_reports'] },
    ] },
    { label: i18n.t({ id: 'admin.management', message: 'Admin' }), pages: [
      { path: '/admin/staff', label: i18n.t('Staff'), any: ['manage_staff'] },
      { path: '/admin/settings', label: i18n.t('Store settings'), any: ['edit_store_settings'] },
    ] },
  ]
  const nav: AdminNav = { areas, groups: groups.map(group => ({ ...group, pages: allowed(group.pages) })).filter(group => group.pages.length) }
  const visible = [...areas, ...nav.groups.flatMap(group => group.pages)].map(page => page.path)
  if (visible.includes('/admin/sales')) visible.push('/admin/coupons')
  // The full-screen editors have no menu or logout, and their way back leads here.
  const landing = visible.find(page => page !== '/admin/menu' && !pageScreen.test(page))
  if (path === '/admin' && landing && landing !== path) return <Navigate to={landing} replace />
  // Staff can still have the earlier address of this screen saved.
  if (path === '/admin/users') return <Navigate to="/admin/customers" replace />
  if (path === '/admin/menu') return <main {...main} className="flex-1 min-w-0"><Outlet key={user.id} /></main>
  if (pageScreen.test(path)) return can(user, 'manage_pages_and_content') ? <main {...main} className="flex-1 min-w-0"><Outlet key={user.id} /></main> : (
    <main {...main} className="flex-1 p-6">
      {denied}
      <a className="inline-flex items-center min-h-11 underline" href="/admin">{i18n.t('Back to admin')}</a>
    </main>
  )

  const open = visible.some(page => page === path || (page !== '/admin' && path.startsWith(`${page}/`)))
  return (
    <div className="admin-app">
      <AdminSidebar nav={nav} onLogout={logout.ask} />
      <div className="flex flex-1 flex-col min-w-0">
        <main {...main} className="admin-main">
          <OtherPages nav={nav} onLogout={logout.ask} />
          {open || missing ? <Outlet key={user.id} /> : denied}
        </main>
        <div className="px-4 md:px-6 text-sm text-ink-muted"><CookieConsent /></div>
      </div>
      <AdminTabs areas={areas} />
      {logout.dialog}
    </div>
  )
}

/** A screen without the admin links, such as the login form in the installed app. */
function PlainPage({ children }: { children: ReactNode }) {
  const main = useMain()
  const logout = useLogout()
  return <div className="admin-app admin-plain">
    <div className="flex flex-wrap items-center justify-end gap-x-5 px-4 text-sm [&_a]:inline-flex [&_a]:items-center [&_a]:min-h-11"><AdminTools onLogout={logout.ask} /></div>
    <main {...main} className="admin-main">{children}</main>
    <div className="px-4 text-sm text-ink-muted"><CookieConsent /></div>
    {logout.dialog}
  </div>
}

export default AdminLayout
