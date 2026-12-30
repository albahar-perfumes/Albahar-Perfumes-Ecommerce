import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { useAuth } from '../../contexts/AuthContext'
import { getAdminStats } from '../../lib/api'
import { can } from '../../lib/types'
import { PageState } from '../../components/PageState'
import { useAdminFetch } from '../../hooks/useAdminFetch'
import { AdminHeading } from './AdminHeading'
import { AdminIcon } from './AdminIcon'
import { Money } from './Money'

export default function AdminDashboard() {
  const { i18n } = useLingui()
  const { user } = useAuth()
  const { data: stats, loading, error } = useAdminFetch(getAdminStats)
  const stock = can(user, 'edit_products_and_stock') || can(user, 'edit_wholesale_prices')

  return <div className="max-w-[55rem]">
    <AdminHeading title={i18n.t('Today')} />
    <PageState loading={loading} error={error && i18n.t('Failed to load stats')}>
      {stats && <>
        <p className="text-sm text-ink-muted">{i18n.t("Today's sales")}</p>
        <p className="text-[min(2.625rem,18cqi)] leading-tight font-bold [&>*]:whitespace-normal"><Money amount={stats.online.total + stats.cash.total} /></p>
        <p className="font-semibold">{i18n.t('{count, plural, =0 {No confirmed orders} one {# confirmed order} other {# confirmed orders}}', { count: stats.online.orders + stats.cash.orders })}</p>
        <div className="flex gap-0.5 h-3 mt-3.5 mb-2.5 bg-surface" aria-hidden="true">
          {stats.online.total > 0 && <i className="admin-online" style={{ flex: stats.online.total }} />}
          {stats.cash.total > 0 && <i className="admin-cash" style={{ flex: stats.cash.total }} />}
        </div>
        {([['admin-online', i18n.t('Online'), stats.online], ['admin-cash', i18n.t('Cash on delivery'), stats.cash]] as const).map(([color, label, sum]) =>
          <p key={color} className="flex flex-wrap justify-between gap-x-3 text-sm">
            <span><i className={`inline-block size-[11px] me-2 ${color}`} aria-hidden="true" />{label} (<bdi>{sum.orders}</bdi>)</span>
            <Money amount={sum.total} />
          </p>)}
        {stats.international.orders > 0 && <div className="mt-2.5 pt-2.5 border-t border-border">
          {([[i18n.t('Kuwait'), stats.online.orders + stats.cash.orders - stats.international.orders, stats.online.total + stats.cash.total - stats.international.total],
            [i18n.t('International'), stats.international.orders, stats.international.total]] as const).map(([label, orders, total]) =>
            <p key={label} className="flex flex-wrap justify-between gap-x-3 text-sm"><span>{label} (<bdi>{orders}</bdi>)</span><Money amount={total} /></p>)}
        </div>}
        <p className="my-3.5 text-sm text-ink-muted">{i18n.t('Total for orders first confirmed today in Kuwait time, after discounts and including delivery fees. We exclude cancelled orders and do not subtract refunds.')}</p>
        <div className="border-y border-border divide-y divide-border">
          <Line to="/admin/orders?view=settlement" label={i18n.t('Pending settlements')} value={<Money amount={stats.settlements.total} />}>
            {i18n.t('{count, plural, =0 {Armada holds no cash} one {Armada holds cash for # order} other {Armada holds cash for # orders}}', { count: stats.settlements.orders })}
          </Line>
          <Line to={stock ? '/admin/products?low=1' : undefined} label={i18n.t('Sizes with fewer than 5 bottles left')} value={stats.lowSizes} warn={stats.lowSizes > 0} />
        </div>
      </>}
    </PageState>
  </div>
}

function Line({ to, label, value, warn, children }: { to?: string; label: string; value: ReactNode; warn?: boolean; children?: ReactNode }) {
  const className = 'flex flex-wrap items-center gap-x-2.5 min-h-16 py-2'
  const content = <>
    <span className="flex-1 min-w-[min(9rem,100%)]"><span className="block font-semibold">{label}</span>{children && <span className="block text-sm text-ink-muted">{children}</span>}</span>
    <span className={`font-semibold tabular-nums ${warn ? 'text-destructive' : ''}`}>{value}</span>
    {to && <AdminIcon name="go" size={18} />}
  </>
  return to ? <Link to={to} className={className}>{content}</Link> : <div className={className}>{content}</div>
}
