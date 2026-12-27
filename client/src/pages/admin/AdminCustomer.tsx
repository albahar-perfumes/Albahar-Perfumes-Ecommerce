import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { getAdminCustomer, updateUserWholesale } from '../../lib/api'
import { can, type CustomerOrder } from '../../lib/types'
import { useAuth } from '../../contexts/AuthContext'
import { useLocale } from '../../contexts/LocaleContext'
import { useAdminFetch } from '../../hooks/useAdminFetch'
import { statusLabel } from '../../lib/orderLabels'
import { PageState } from '../../components/PageState'
import { AdminHeading } from './AdminHeading'
import { AdminIcon } from './AdminIcon'
import { Money } from './Money'
import { customerName, customerPhone } from './customerLabels'

export default function AdminCustomer() {
  const id = Number(useParams().id)
  return <CustomerDetails key={id} id={id} />
}

function CustomerDetails({ id }: { id: number }) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { user } = useAuth()
  const { state } = useLocation()
  const navigate = useNavigate()
  const { data: customer, loading, error } = useAdminFetch(signal => getAdminCustomer(id, signal), [id])
  const [changed, setChanged] = useState<boolean>()
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const wholesale = changed ?? !!customer?.is_wholesale

  async function toggle() {
    if (saving) return
    setSaving(true); setFailed(false)
    try {
      await updateUserWholesale(id, !wholesale)
      setChanged(!wholesale)
    } catch { setFailed(true) } finally { setSaving(false) }
  }

  function payment({ payment_method: method, payment_status: status }: CustomerOrder) {
    const cash = method === 'cash_on_delivery'
    if (status === 'paid') return cash ? i18n.t('Paid in cash') : i18n.t('Paid online')
    if (status === 'pending') return cash ? i18n.t('Awaiting cash payment') : i18n.t('Awaiting online payment')
    return statusLabel(status)
  }
  const day = (value: string) => new Date(`${value.replace(' ', 'T')}Z`).toLocaleDateString(locale === 'ar' ? 'ar-KW-u-nu-latn' : 'en-GB',
    { timeZone: 'Asia/Kuwait', day: 'numeric', month: 'short', year: 'numeric' })

  return <div className="max-w-[55rem]">
    <AdminHeading title={customer ? customerName(customer, locale) : i18n.t('Customer')} tabTitle={i18n.t('Customer')}
      // The list keeps its search only on its own history entry.
      back={state?.listed ? () => navigate(-1) : '/admin/customers'} />
    <PageState loading={loading} error={error && i18n.t('Could not load this customer.')}>
      {customer && <>
        {customer.phone && <p><bdi dir="ltr">{customerPhone(customer.phone)}</bdi></p>}
        <p className="mb-3 text-sm text-ink-muted"><bdi>{customer.email}</bdi></p>
        {customer.phone && <div className="admin-two">
          <a className="admin-button" href={`tel:${customer.phone}`}><AdminIcon name="call" size={19} />{i18n.t('Call')}</a>
          <a className="admin-button" href={`https://wa.me/${customer.phone.slice(1)}`} target="_blank" rel="noopener noreferrer"><AdminIcon name="chat" size={19} />{i18n.t('WhatsApp')}</a>
        </div>}
        <label className="flex items-center gap-2.5 min-h-[4.25rem] py-2">
          <span className="flex-1 min-w-0"><span className="block font-semibold">{i18n.t('Wholesale customer')}</span>
            <span className="block text-sm text-ink-muted">{i18n.t('For manual orders only')}</span></span>
          <input type="checkbox" role="switch" className="admin-switch" checked={wholesale} aria-disabled={saving || undefined}
            disabled={!can(user, 'edit_wholesale_prices')} onChange={() => void toggle()} />
        </label>
        {failed && <p role="alert" className="pb-3 text-destructive">{i18n.t('Could not save. Check your connection and try again.')}</p>}
        <h2 className="pt-3.5 pb-1.5 border-t border-border font-semibold">{i18n.t('{count, plural, =0 {No orders} one {# order} other {# orders}}', { count: customer.orders.length })}</h2>
        <ul className="border-t border-border divide-y divide-border">{customer.orders.map(order => <li key={order.id}>
          <Link to={`/admin/orders?q=${order.id}`} className="flex flex-wrap items-center gap-x-2.5 min-h-[4.375rem] py-2">
            <span className="flex-1 min-w-[min(11rem,100%)]">
              <span className="block"><bdi className="font-semibold">{order.id}</bdi> <span className="text-sm text-ink-muted">{day(order.created_at)}</span></span>
              <span className="block text-sm">{statusLabel(order.status)} · {payment(order)}</span>
            </span>
            <span className="font-semibold"><Money amount={order.total} /></span>
            <AdminIcon name="go" size={18} />
          </Link>
        </li>)}</ul>
      </>}
    </PageState>
  </div>
}
