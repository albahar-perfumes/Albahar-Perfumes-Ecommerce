import { Outlet, Link, useLocation, Navigate } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'
import { hasAdminNavigation } from '../../lib/types'
import { useLocale } from '../../contexts/LocaleContext'
import { i18n } from '@lingui/core'

const nav = [
  { path: '/admin', labelEn: 'Dashboard', labelAr: 'لوحة التحكم' },
  { path: '/admin/products', labelEn: 'Products', labelAr: 'المنتجات' },
  { path: '/admin/categories', labelEn: 'Categories', labelAr: 'التصنيفات' },
  { path: '/admin/orders', labelEn: 'Orders', labelAr: 'الطلبات' },
  { path: '/admin/coupons', labelEn: 'Coupons', labelAr: 'الكوبونات' },
  { path: '/admin/users', labelEn: 'Users', labelAr: 'المستخدمين' },
  { path: '/admin/reviews', labelEn: 'Reviews', labelAr: 'التقييمات' },
  { path: '/admin/instagram', labelEn: 'Instagram Feed', labelAr: 'إنستغرام' },
  { path: '/admin/blog', labelEn: 'Blog', labelAr: 'المدونة' },
]

export function AdminLayout() {
  const { user } = useAuth()
  const { locale } = useLocale()
  const location = useLocation()

  if (!user) return <Navigate to="/login" replace />
  if (!hasAdminNavigation(user.role)) return <Navigate to="/" replace />

  return (
    <div className="flex flex-col md:flex-row min-h-[calc(100vh-4rem)]">
      <aside className={`w-full md:w-56 shrink-0 p-4 space-y-1 ltr:border-r rtl:border-l border-border md:border-b-0`}>
        {nav.map((item) => {
          const active = item.path === '/admin' ? location.pathname === '/admin' : location.pathname.startsWith(item.path)
          return (
            <Link
              key={item.path}
              to={item.path}
              aria-current={active ? 'page' : undefined}
              className={`flex min-h-11 items-center px-3 py-2 rounded-lg text-sm ${
                active
                  ? 'bg-primary-dim/30 text-primary-text font-semibold'
                  : 'hover:bg-surface'
              }`}
            >
              {locale === 'ar' ? item.labelAr : item.labelEn}
            </Link>
          )
        })}
        {(user.role === 'owner' || user.permissions?.includes('edit_store_settings')) && (
          <Link to="/admin/settings" aria-current={location.pathname === '/admin/settings' ? 'page' : undefined} className="flex min-h-11 items-center px-3 py-2 rounded-lg text-sm aria-[current=page]:bg-primary-dim/30 aria-[current=page]:text-primary-text aria-[current=page]:font-semibold hover:bg-surface">
            {i18n.t('Store settings')}
          </Link>
        )}
      </aside>
      <main className="min-w-0 flex-1 p-4 sm:p-6 [overflow-wrap:anywhere]">
        <Outlet />
      </main>
    </div>
  )
}

export default AdminLayout
