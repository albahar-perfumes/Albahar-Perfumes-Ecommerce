import { useRef, useState } from 'react'
import { useLingui } from '@lingui/react'
import { Input } from '../../components/Input'
import { PricingState } from '../../components/PageState'
import { useAdminFetch } from '../../hooks/useAdminFetch'
import { fetchApi } from '../../lib/api/core'
import { kuwaitInput } from '../../lib/kuwaitTime'
import type { AdminOrder } from '../../lib/types'

type Row = Pick<AdminOrder, 'utm_source' | 'utm_campaign'> & { orders: number }

export default function OrderSourceReport() {
  const { i18n } = useLingui()
  const today = kuwaitInput(new Date().toISOString()).slice(0, 10)
  const [from, setFrom] = useState(today.slice(0, 8) + '01')
  const [to, setTo] = useState(today)
  const range = from && to && from <= to ? `from=${from}&to=${to}` : ''
  return <div className="max-w-4xl grid grid-cols-[1fr_auto] gap-y-4 items-baseline">
    <h1 className="text-2xl font-semibold ltr:pr-3 rtl:pl-3">{i18n.t('Order source report')}</h1>
    <div className="col-span-2 grid grid-cols-2 gap-2 sm:gap-4 max-w-lg text-sm [&_label]:min-w-0 [&_input]:min-w-0 [&_input]:max-w-full [&_input]:px-1 sm:[&_input]:px-3 [&_input]:mt-1 [&_input]:min-h-11">
      <label>{i18n.t('From (Kuwait time)')}<Input type="date" required max={to} value={from} onChange={e => setFrom(e.target.value)} /></label>
      <label>{i18n.t('To (Kuwait time)')}<Input type="date" required min={from} value={to} onChange={e => setTo(e.target.value)} /></label>
    </div>
    <p className="col-span-2 text-sm text-ink-muted">{i18n.t('Excludes cancelled orders.')}</p>
    {range ? <Rankings key={range} range={range} /> : <p role="alert" className="col-span-2">{i18n.t('Choose a valid date range.')}</p>}
  </div>
}

function Filter({ label, empty, options, value, onChange }: {
  label: string; empty: string; options: (string | null)[]; value?: string | null; onChange: (value?: string | null) => void
}) {
  const { i18n } = useLingui()
  const choices = [...new Set(options)]
  return <label className="min-w-0">{label}
    <select className="block w-full min-h-11 mt-1 p-2 rounded-sm border border-border bg-surface-raised"
      value={value === undefined ? '' : choices.indexOf(value)}
      onChange={e => onChange(choices[e.target.selectedIndex - 1])}>
      <option value="">{i18n.t('All')}</option>
      {choices.map((choice, index) => <option dir="auto" key={index} value={index}>{choice ?? empty}</option>)}
    </select>
  </label>
}

function Rankings({ range }: { range: string }) {
  const { i18n } = useLingui()
  const results = useRef<HTMLElement>(null)
  const { data, loading, error, reload } = useAdminFetch(signal =>
    fetchApi<Row[]>(`/admin/order-source-report?${range}`, undefined, signal), [range])
  const [source, setSource] = useState<string | null>()
  const [campaign, setCampaign] = useState<string | null>()
  const rows = (data ?? []).filter(row => (source === undefined || row.utm_source === source) &&
    (campaign === undefined || row.utm_campaign === campaign))
  return <>
    {!loading && !error && <p role="status" className="col-start-2 row-start-1 text-primary-text font-semibold">
      {i18n.t('Orders')} <bdi>{rows.reduce((sum, row) => sum + row.orders, 0)}</bdi>
    </p>}
    <section ref={results} tabIndex={-1} aria-label={i18n.t('Order source report')} className="col-span-2">
      {!!data?.length && <div className="grid grid-cols-2 gap-2 sm:gap-4 max-w-lg text-sm mb-5">
        <Filter label={i18n.t('Order source')} empty={i18n.t('No source')} options={data.map(row => row.utm_source)} value={source} onChange={setSource} />
        <Filter label={i18n.t('Campaign')} empty={i18n.t('No campaign')} options={data.map(row => row.utm_campaign)} value={campaign} onChange={setCampaign} />
      </div>}
      <PricingState loading={loading} error={error} empty={!rows.length} emptyMessage={i18n.t('No orders found')}>
        <ol className="space-y-4 tabular-nums">
          {rows.map(row => <li key={JSON.stringify([row.utm_source, row.utm_campaign])} className="grid grid-cols-[1fr_1fr_minmax(2.5rem,auto)] items-center gap-3">
            <div>
              <span className="sr-only">{i18n.t('Order source')} </span><bdi>{row.utm_source ?? i18n.t('No source')}</bdi>
              <span className="block sm:inline text-ink-muted"><span aria-hidden="true" className="hidden sm:inline"> · </span>
                <span className="sr-only">{i18n.t('Campaign')} </span><bdi>{row.utm_campaign ?? i18n.t('No campaign')}</bdi>
              </span>
            </div>
            <div aria-hidden="true" className="h-2 bg-primary" style={{ width: `${100 * row.orders / rows[0].orders}%` }} />
            <strong className="text-end font-semibold"><span className="sr-only">{i18n.t('Orders')} </span>{row.orders}</strong>
          </li>)}
        </ol>
      </PricingState>
      {error && <button type="button" className="min-h-11 underline" onClick={() => {
        results.current?.focus({ preventScroll: true })
        reload()
      }}>{i18n.t('Retry')}</button>}
    </section>
  </>
}
