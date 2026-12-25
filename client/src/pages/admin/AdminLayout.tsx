import { Outlet, Link, useLocation, Navigate } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'
import { can, hasAdminNavigation, type Permission } from '../../lib/types'
import { useLingui } from '@lingui/react'
import { useEffect, useState } from 'react'
import { fetchApi } from '../../lib/api/core'
import type { User } from '../../lib/types'
import { useAdminFetch } from '../../hooks/useAdminFetch'
import { LoginPage } from '../LoginPage'
import { isInstalledApp } from '../../lib/adminApp'
import { AdminNotice } from './AdminNotice'
import { InstallApp } from './InstallApp'
import { isStaffPreview, pageScreen } from '../../lib/pageScreens'

function RefreshLegacyProfile() {
  const { updateUser } = useAuth()
  const { i18n } = useLingui()
  const { data, error } = useAdminFetch(signal => fetchApi<User>('/auth/me', undefined, signal))
  useEffect(() => { if (data) updateUser(data) }, [data, updateUser])
  return error ? <Navigate to="/login" replace /> : <p role="status">{i18n.t('Loading...')}</p>
}

export function AdminLayout() {
  return <><AdminNotice /><AdminContent /></>
}

function AdminContent() {
  const { user, requestedLogout, logoutPending, logoutFailed } = useAuth()
  const { i18n } = useLingui()
  const { pathname, hash } = useLocation()
  const path = pathname.toLowerCase().replace(/\/+$/, '')
  const preview = isStaffPreview(path, hash)
  // The shop's login page is outside the installed app, so staff sign in here.
  const installed = isInstalledApp()
  // The shop cannot load offline. Keep the login form here so a delayed logout cannot interrupt the next login.
  const [stay, setStay] = useState(false)
  if (logoutFailed && !stay) setStay(true)

  if (!user && (installed || stay || (preview && !requestedLogout))) return <LoginPage staffPreview />
  // Leaving before the server answers could end on a browser error page, which cannot finish the logout.
  if (!user && logoutPending) return null
  if (!user) return <Navigate to={requestedLogout ? '/' : '/login'} replace />
  if (requestedLogout) return null
  if ((preview || installed) && !hasAdminNavigation(user.role)) return <p className="p-6" role="alert">{i18n.t('You do not have access to this page. Ask the owner for permission.')}</p>
  if (!hasAdminNavigation(user.role)) return <Navigate to="/" replace />
  if (user.role !== 'staff' && user.role !== 'owner') return <RefreshLegacyProfile />
  const nav: { path: string; label: string; any: Permission[] }[] = [
    { path: '/admin', label: i18n.t('Dashboard'), any: ['view_orders'] },
    { path: '/admin/products', label: i18n.t('Products'), any: ['edit_products_and_stock', 'edit_wholesale_prices'] },
    { path: '/admin/documents', label: i18n.t({ id: 'admin.documents', message: 'Product documents' }), any: ['manage_documents_and_library'] },
    { path: '/admin/categories', label: i18n.t('Categories'), any: ['edit_products_and_stock'] },
    { path: '/admin/orders', label: i18n.t('Orders'), any: ['view_orders', 'create_manual_orders'] },
    { path: '/admin/order-source-report', label: i18n.t('Order source report'), any: ['view_orders'] },
    { path: '/admin/sales', label: i18n.t('Sales'), any: ['manage_sales_and_discount_codes'] },
    { path: '/admin/coupons', label: i18n.t('Discount codes'), any: ['manage_sales_and_discount_codes'] },
    { path: '/admin/partners', label: i18n.t('Partners'), any: ['manage_sales_and_discount_codes'] },
    { path: '/admin/partner-report', label: i18n.t('Partner report'), any: ['view_partner_reports'] },
    { path: '/admin/staff', label: i18n.t('Staff'), any: ['manage_staff'] },
    { path: '/admin/users', label: i18n.t('Users'), any: ['manage_staff'] },
    { path: '/admin/reviews', label: i18n.t('Reviews'), any: ['manage_reviews'] },
    { path: '/admin/instagram', label: i18n.t('Instagram Feed'), any: ['manage_pages_and_content'] },
    { path: '/admin/blog', label: i18n.t('Blog'), any: ['manage_pages_and_content'] },
    { path: '/admin/homepage', label: i18n.t('Homepage editor'), any: ['manage_pages_and_content'] },
    { path: '/admin/pages', label: i18n.t('Pages'), any: ['manage_pages_and_content'] },
    { path: '/admin/menu', label: i18n.t('Menu editor'), any: ['manage_pages_and_content'] },
    { path: '/admin/settings', label: i18n.t('Store settings'), any: ['edit_store_settings'] },
  ]
  const visible = nav.filter(item => item.any.some(permission => can(user, permission)))
  if (path === '/admin' && visible.length && visible[0].path !== path) return <Navigate to={visible[0].path} replace />
  if (path === '/admin/menu') return <Outlet key={user.id} />
  if (pageScreen.test(path)) return can(user, 'manage_pages_and_content') ? <Outlet key={user.id} /> : (
    <div className="p-6">
      <p role="alert">{i18n.t('You do not have access to this page. Ask the owner for permission.')}</p>
      <a className="inline-flex items-center min-h-11 underline" href="/admin">{i18n.t('Back to admin')}</a>
    </div>
  )

  return (
    <div className="flex flex-col md:flex-row min-h-[calc(100vh-4rem)]">
      <aside className="flex flex-wrap md:block w-full md:w-56 shrink-0 p-4 md:space-y-1 md:border-e border-border">
        {visible.map(item => (
          <Link key={item.path} to={item.path} aria-current={item.path === path ? 'page' : undefined}
            className="flex min-h-11 items-center px-3 py-2 rounded-lg text-sm aria-[current=page]:bg-primary-dim/30 aria-[current=page]:text-primary-text aria-[current=page]:font-semibold hover:bg-surface">
            {item.label}
          </Link>
        ))}
        <InstallApp />
      </aside>
      <main className="min-w-0 flex-1 p-4 sm:p-6 [overflow-wrap:anywhere]">
        {visible.some(item => item.path === path) ? <Outlet key={user.id} /> : (
          <p role="alert">{i18n.t('You do not have access to this page. Ask the owner for permission.')}</p>
        )}
      </main>
    </div>
  )
}

export default AdminLayout
