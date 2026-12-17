import { Outlet, Link, useLocation, Navigate } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'
import { can, hasAdminNavigation, type Permission } from '../../lib/types'
import { useLocale } from '../../contexts/LocaleContext'

const nav: { path: string; en: string; ar: string; any: Permission[] }[] = [
  { path: '/admin', en: 'Dashboard', ar: 'لوحة التحكم', any: ['view_orders'] },
  { path: '/admin/products', en: 'Products', ar: 'المنتجات', any: ['edit_products_and_stock', 'edit_wholesale_prices'] },
  { path: '/admin/categories', en: 'Categories', ar: 'التصنيفات', any: ['edit_products_and_stock'] },
  { path: '/admin/orders', en: 'Orders', ar: 'الطلبات', any: ['view_orders', 'create_manual_orders'] },
  { path: '/admin/coupons', en: 'Coupons', ar: 'الكوبونات', any: ['manage_sales_and_discount_codes'] },
  { path: '/admin/staff', en: 'Staff', ar: 'الموظفون', any: ['manage_staff'] },
  { path: '/admin/users', en: 'Users', ar: 'المستخدمون', any: ['manage_staff'] },
  { path: '/admin/reviews', en: 'Reviews', ar: 'التقييمات', any: ['manage_reviews'] },
  { path: '/admin/instagram', en: 'Instagram Feed', ar: 'إنستغرام', any: ['manage_pages_and_content'] },
  { path: '/admin/blog', en: 'Blog', ar: 'المدونة', any: ['manage_pages_and_content'] },
  { path: '/admin/settings', en: 'Store settings', ar: 'إعدادات المتجر', any: ['edit_store_settings'] },
]

export function AdminLayout() {
  const { user } = useAuth()
  const { locale } = useLocale()
  const path = useLocation().pathname.toLowerCase().replace(/\/+$/, '')

  if (!user) return <Navigate to="/login" replace />
  if (!hasAdminNavigation(user.role)) return <Navigate to="/" replace />
  const visible = nav.filter(item => item.any.some(permission => can(user, permission)))
  if (path === '/admin' && visible.length && visible[0].path !== path) return <Navigate to={visible[0].path} replace />

  return (
    <div className="flex flex-col md:flex-row min-h-[calc(100vh-4rem)]">
      <aside className="flex flex-wrap md:block w-full md:w-56 shrink-0 p-4 md:space-y-1 md:border-e border-border">
        {visible.map(item => (
          <Link key={item.path} to={item.path} aria-current={item.path === path ? 'page' : undefined}
            className="flex min-h-11 items-center px-3 py-2 rounded-lg text-sm aria-[current=page]:bg-primary-dim/30 aria-[current=page]:text-primary-text aria-[current=page]:font-semibold hover:bg-surface">
            {locale === 'ar' ? item.ar : item.en}
          </Link>
        ))}
      </aside>
      <main className="min-w-0 flex-1 p-4 sm:p-6 [overflow-wrap:anywhere]">
        {visible.some(item => item.path === path) ? <Outlet key={user.id} /> : (
          <p role="alert">{locale === 'ar' ? 'ليس لديك صلاحية لفتح هذه الصفحة. اطلب من المالك منحك الصلاحية.' : 'You do not have access to this page. Ask the owner for permission.'}</p>
        )}
      </main>
    </div>
  )
}

export default AdminLayout
