import { useAuth } from '../../contexts/AuthContext'
import { useLocale } from '../../contexts/LocaleContext'
import { useLingui } from '@lingui/react'
import { getAdminStats } from '../../lib/api'
import { formatKWD } from '../../lib/pricing'
import { Seo } from '../../components/Seo'
import { PageState } from '../../components/PageState'
import type { AdminStats } from '../../lib/types'
import { i18n } from '@lingui/core'
import { useAdminFetch } from '../../hooks/useAdminFetch'

export function AdminDashboard() {
  useLingui()
  const { user } = useAuth()
  const { locale } = useLocale()
  const { data: stats, loading, error } = useAdminFetch<AdminStats>(getAdminStats, [], i18n.t('Failed to load stats'))

  return (
    <div>
      <Seo title={i18n.t('Admin Dashboard')} />
      <h1 className="text-2xl font-semibold mb-6">{i18n.t('Admin Dashboard')}</h1>
      <p className="text-ink-dim mb-6">{i18n.t('Welcome')}, {locale === 'ar' ? user?.name_ar : user?.name_en}</p>

      <PageState loading={loading} error={error}>
        {stats && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label={i18n.t('Products')} value={stats.productCount} />
            <StatCard label={i18n.t('Orders')} value={stats.orderCount} />
            <StatCard label={i18n.t('Customers')} value={stats.userCount} />
            <StatCard label={i18n.t('Revenue')} value={formatKWD(stats.revenue)} />
            <StatCard label={i18n.t('Pending Orders')} value={stats.pendingOrders} warn />
            <StatCard label={i18n.t('Low Stock (<5)')} value={stats.lowStock} warn />
            <StatCard label={i18n.t('Out of Stock')} value={stats.outOfStock} critical />
            <StatCard label={i18n.t('Avg Order Value')} value={stats.orderCount > 0 ? formatKWD(Math.round(stats.revenue / stats.orderCount)) : '—'} />
          </div>
        )}
      </PageState>
    </div>
  )
}

export default AdminDashboard

function StatCard({ label, value, warn, critical }: { label: string; value: string | number; warn?: boolean; critical?: boolean }) {
  const color = critical ? 'text-destructive' : warn ? 'text-accent' : ''
  return (
    <div className="p-4 rounded-md border border-border">
      <p className="text-sm text-ink-dim">{label}</p>
      <p className={`text-2xl font-bold mt-1 ${color}`}>{value}</p>
    </div>
  )
}
