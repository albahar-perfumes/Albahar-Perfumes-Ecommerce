import { useEffect, useState } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import { useLocale } from '../../contexts/LocaleContext'
import { useLingui } from '@lingui/react'
import { getAdminStats } from '../../lib/api'
import { formatKWD } from '../../lib/pricing'
import { Seo } from '../../components/Seo'
import { PageState } from '../../components/PageState'
import type { AdminStats } from '../../lib/types'
import { i18n } from '@lingui/core'

export function AdminDashboard() {
  useLingui()
  const { user } = useAuth()
  const { locale } = useLocale()
  const [stats, setStats] = useState<AdminStats | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const ac = new AbortController()
    
    setLoading(true)
    getAdminStats(ac.signal).then((s) => { setStats(s); setError('') }).catch((e) => {
      if (e?.name === 'AbortError') return
      setError(e instanceof Error ? e.message : i18n.t('Failed to load stats'))
    }).finally(() => setLoading(false))
    return () => ac.abort()
  }, [])

  return (
    <div>
      <Seo title={i18n.t('Admin Dashboard')} />
      <h1 className="text-2xl font-bold mb-6">{i18n.t('Admin Dashboard')}</h1>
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

function StatCard({ label, value, warn, critical }: { label: string; value: string | number; warn?: boolean; critical?: boolean }) {
  const color = critical ? 'text-destructive' : warn ? 'text-amber-600' : ''
  return (
    <div className="p-4 rounded-md border border-border">
      <p className="text-sm text-ink-dim">{label}</p>
      <p className={`text-2xl font-bold mt-1 ${color}`}>{value}</p>
    </div>
  )
}
