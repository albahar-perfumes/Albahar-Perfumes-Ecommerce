import { useState } from 'react'
import { useLingui } from '@lingui/react'
import { Input } from '../../components/Input'
import { PricingState } from '../../components/PageState'
import { useAdminFetch } from '../../hooks/useAdminFetch'
import { fetchApi } from '../../lib/api/core'
import { kuwaitInput } from '../../lib/kuwaitTime'
import { formatKWD } from '../../lib/pricing'

type Row = { partner_id: number; partner_name: string; code: string; orders: number; sales: number; discount: number; refunded: number }

export default function PartnerReport() {
  const { i18n } = useLingui()
  const today = kuwaitInput(new Date().toISOString()).slice(0,10)
  const [from, setFrom] = useState(today.slice(0,8) + '01')
  const [to, setTo] = useState(today)
  const range = from && to && from <= to ? `from=${from}&to=${to}` : ''
  return <div className="max-w-5xl">
    <h1 className="text-2xl font-semibold mb-6">{i18n.t('Partner report')}</h1>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-xl mb-4 [&_label]:min-w-0 [&_input]:min-w-0 [&_input]:max-w-full [&_input]:px-2">
      <label>{i18n.t('From (Kuwait time)')}<Input type="date" required max={to} value={from} onChange={e => setFrom(e.target.value)} /></label>
      <label>{i18n.t('To (Kuwait time)')}<Input type="date" required min={from} value={to} onChange={e => setTo(e.target.value)} /></label>
    </div>
    <p className="text-ink-muted mb-4">{i18n.t('Sales exclude delivery and show the subtotal before the discount code. Cancelled orders are excluded.')}</p>
    <ReportRows key={range} range={range} />
  </div>
}

function ReportRows({ range }: { range: string }) {
  const { i18n } = useLingui()
  const { data, loading, error } = useAdminFetch(signal => range
    ? fetchApi<Row[]>(`/admin/partner-report?${range}`, undefined, signal) : Promise.resolve([]), [range])
  return <PricingState loading={loading} error={error} empty={!data?.length}>
      {[0,1].map(refunded => {
        const rows = data?.filter(r => r.refunded === refunded)
        if (!rows?.length) return null
        const caption = refunded ? i18n.t('Refunded orders') : i18n.t('Orders without refunds')
        return <div key={refunded} className="mb-6">
          <h2 className="font-semibold text-lg mb-3">{caption}</h2>
          <div className="sm:hidden divide-y divide-border">{rows.map((r,index) => <div key={index} className="py-3">
            <p className="font-semibold"><bdi>{r.partner_name}</bdi> · <bdi>{r.code}</bdi></p>
            <dl className="grid grid-cols-[1fr_auto] gap-1 mt-2 tabular-nums">
              <dt>{i18n.t('Orders')}</dt><dd>{r.orders}</dd>
              <dt>{i18n.t('Sales value')}</dt><dd><bdi>{formatKWD(r.sales)}</bdi></dd>
              <dt>{i18n.t('Discount')}</dt><dd><bdi>{formatKWD(r.discount)}</bdi></dd>
            </dl>
          </div>)}</div>
          <div className="hidden sm:block overflow-x-auto">
          <table aria-label={caption} className="w-full text-sm tabular-nums [&_th]:text-start [&_td]:px-2 [&_th]:px-2 [&_td]:py-3 [&_tr]:border-b [&_tr]:border-border [&_th]:whitespace-nowrap">
            <thead><tr><th>{i18n.t('Partner')}</th><th>{i18n.t('Discount code')}</th><th>{i18n.t('Orders')}</th><th>{i18n.t('Sales value')}</th><th>{i18n.t('Discount')}</th></tr></thead>
            <tbody>{rows.map((r,index) => <tr key={index}><td><bdi>{r.partner_name}</bdi></td><td><bdi>{r.code}</bdi></td><td>{r.orders}</td>
              <td><bdi>{formatKWD(r.sales)}</bdi></td><td><bdi>{formatKWD(r.discount)}</bdi></td></tr>)}</tbody>
          </table>
          </div>
        </div>
      })}
  </PricingState>
}
