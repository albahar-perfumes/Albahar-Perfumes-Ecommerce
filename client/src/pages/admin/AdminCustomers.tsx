import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { getAdminCustomers } from '../../lib/api'
import { useAuth } from '../../contexts/AuthContext'
import { useLocale } from '../../contexts/LocaleContext'
import { useAdminPage } from '../../hooks/useAdminFetch'
import { PageState } from '../../components/PageState'
import { AdminPagination } from '../../components/AdminPagination'
import { AdminHeading } from './AdminHeading'
import { AdminIcon } from './AdminIcon'
import { AdminSearch } from './AdminSearch'
import { customerName, customerPhone } from './customerLabels'

// A search can be a name or a phone number. The address would keep it on screen after logout and in the browser history.
const searches = new Map<string, string>()

export default function AdminCustomers() {
  const { user } = useAuth()
  const page = `${user?.id} ${useLocation().key}`
  return <Customers key={page} page={page} />
}

function Customers({ page }: { page: string }) {
  const { i18n } = useLingui()
  const [q, setQ] = useState(() => searches.get(page) ?? '')
  return <div className="max-w-[55rem]">
    <AdminHeading title={i18n.t('Customers')} />
    <AdminSearch label={i18n.t('Name, phone or email')} q={q} onSearch={text => { searches.set(page, text); setQ(text) }} />
    <CustomerList key={q} q={q} />
  </div>
}

function CustomerList({ q }: { q: string }) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { data, response, loading, error, pagination } = useAdminPage((page, signal) => getAdminCustomers(page, signal, q), '')
  return <>
    <p role="status" className="pt-3 pb-1.5 text-sm text-ink-muted">
      {q && response && i18n.t('{count, plural, =0 {No matches} one {# match} other {# matches}}', { count: response.total })}
    </p>
    <PageState loading={loading} error={error && i18n.t('Could not load customers.')} empty={!q && !data.length} emptyMessage={i18n.t('No customers yet')}>
      <ul className="divide-y divide-border">{data.map(customer => {
        const name = customerName(customer, locale), contact = customer.phone ? customerPhone(customer.phone) : customer.email
        return <li key={customer.id}>
        <Link to={`/admin/customers/${customer.id}`} state={{ listed: true }} className="flex flex-wrap items-center gap-x-2.5 min-h-[4.375rem] py-2">
          <span className="flex-1 min-w-[min(9rem,100%)]">
            <bdi className="block font-semibold">{name}</bdi>
            {contact !== name && <bdi dir="ltr" className="text-sm text-ink-muted">{contact}</bdi>}
          </span>
          <span className="text-sm">{i18n.t('{count, plural, =0 {No orders} one {# order} other {# orders}}', { count: customer.order_count })}</span>
          <AdminIcon name="go" size={20} />
        </Link>
      </li>
      })}</ul>
    </PageState>
    <AdminPagination {...pagination} />
  </>
}
