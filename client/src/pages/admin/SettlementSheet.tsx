import { useState } from 'react'
import { useLingui } from '@lingui/react'
import { Button } from '../../components/Button'
import { AdminPagination } from '../../components/AdminPagination'
import { PageState } from '../../components/PageState'
import { Sheet } from '../../components/Sheet'
import { useAdminPage } from '../../hooks/useAdminFetch'
import { getPendingSettlements, receiveSettlements } from '../../lib/api/admin'
import { orderTime, paymentLabel } from '../../lib/orderLabels'
import { formatKWD } from '../../lib/pricing'
import { ReceivedDate } from './OrderForms'
import { useDraft } from './useDraft'

/** Records one transfer from Armada that covers several orders. */
export function SettlementSheet({ locale, onRecorded, onClose }: { locale: string; onRecorded: () => void; onClose: () => void }) {
  const { i18n } = useLingui()
  const { data: orders, loading, error, reload, pagination } = useAdminPage(getPendingSettlements, i18n.t('Failed to load orders'))
  const [selected, setSelected] = useState<number[]>([])
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState('')
  const picked = orders.filter(o => selected.includes(o.id))
  const all = picked.length === orders.length
  useDraft(picked.length > 0 && 'unsaved')
  useDraft(saving ? 'saving' : !!failure && 'failed')
  const sum = formatKWD(picked.reduce((total, o) => total + Math.round(o.total * 1000), 0) / 1000)

  async function save(date: string) {
    if (saving) return
    setFailure('')
    if (!picked.length) return setFailure(i18n.t('Select the orders this transfer covers.'))
    setSaving(true)
    try {
      await receiveSettlements(picked.map(o => o.id), date)
      onRecorded()
    } catch {
      setFailure(i18n.t('Could not confirm the settlement. Check the orders before trying again.'))
      setSelected([])
      reload()
    } finally { setSaving(false) }
  }

  return <Sheet title={i18n.t('Pending settlements')} onClose={onClose} locked={saving}>
    {failure && <p role="alert" className="mb-3 text-sm font-semibold text-destructive">{failure}</p>}
    <PageState loading={loading} error={error} empty={!orders.length} emptyMessage={i18n.t('No orders found')}>
      <form className="space-y-4" onSubmit={event => {
        event.preventDefault()
        void save(String(new FormData(event.currentTarget).get('date')))
      }}>
        <div>
          <Button type="button" variant="ghost" className="min-h-11 underline disabled:opacity-60" disabled={saving} onClick={() => setSelected(all ? [] : orders.map(o => o.id))}>
            {all ? i18n.t('Clear selection') : i18n.t('Select all on this page')}
          </Button>
          <ul className="divide-y divide-border">{orders.map(order => <li key={order.id}>
            <label className="flex items-center gap-3 min-h-14 py-2 cursor-pointer">
              <input type="checkbox" className="size-5 flex-none" checked={selected.includes(order.id)} disabled={saving}
                onChange={() => setSelected(ids => ids.includes(order.id) ? ids.filter(id => id !== order.id) : [...ids, order.id])} />
              <span className="flex-1 min-w-0"><span className="block font-semibold"><bdi>#{order.id}</bdi> {locale === 'ar' ? order.user_name_ar : order.user_name_en}</span>
                <span className="block text-sm text-ink-muted">{paymentLabel(order)} · <bdi>{orderTime(order.created_at, locale)}</bdi></span></span>
              <bdi className="text-sm">{formatKWD(order.total)}</bdi>
            </label>
          </li>)}</ul>
        </div>
        <div className="grid gap-3 bg-surface p-3 text-sm">
          <p className="text-base font-semibold" role="status">{i18n.t('{count, plural, one {# order} other {# orders}} selected', { count: picked.length })} · <bdi>{sum}</bdi></p>
          <ReceivedDate orders={picked} saving={saving} />
          <button aria-disabled={saving} className="min-h-12 px-3 py-2 font-semibold bg-primary-button text-white cursor-pointer aria-disabled:opacity-60">{i18n.t('Mark received')}</button>
        </div>
      </form>
    </PageState>
    <AdminPagination {...pagination} disabled={saving} setPage={page => { setSelected([]); setFailure(''); pagination.setPage(page) }} />
  </Sheet>
}
