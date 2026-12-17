import { useLingui } from '@lingui/react'
import { getAdminUsers, updateUserWholesale } from '../../lib/api'
import { Seo } from '../../components/Seo'
import { PageState } from '../../components/PageState'
import { can, type AdminUser } from '../../lib/types'
import { useAuth } from '../../contexts/AuthContext'
import { i18n } from '@lingui/core'
import { useAdminPage } from '../../hooks/useAdminFetch'
import { AdminPagination } from '../../components/AdminPagination'

export function AdminUsers() {
  useLingui()
  const { user } = useAuth()
  const wholesale = can(user, 'edit_wholesale_prices')
  const { data: users, loading, error, reload: load, pagination } = useAdminPage(getAdminUsers, i18n.t('Failed to load users'))

  function toggleWholesale(u: AdminUser) {
    updateUserWholesale(u.id, !u.is_wholesale).then(load).catch(console.error)
  }

  return (
    <div>
      <Seo title={i18n.t('Manage Users')} />
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-semibold">{i18n.t('Users')}</h1>
      </div>

      <PageState loading={loading} error={error} empty={!loading && !error && (users || []).length === 0} emptyMessage={i18n.t('No users found')}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-neutral-border text-start">
                <th className="pb-2 font-semibold">{i18n.t('ID')}</th>
                <th className="pb-2 font-semibold">{i18n.t('Email')}</th>
                <th className="pb-2 font-semibold">{i18n.t('Name (EN)')}</th>
                <th className="pb-2 font-semibold">{i18n.t('Name (AR)')}</th>
                <th className="pb-2 font-semibold">{i18n.t('Role')}</th>
                {wholesale && <th className="pb-2 font-semibold">{i18n.t('Wholesale')}</th>}
                <th className="pb-2 font-semibold">{i18n.t('Orders')}</th>
                <th className="pb-2 font-semibold">{i18n.t('Joined')}</th>
              </tr>
            </thead>
            <tbody>
              {(users || []).map((u) => (
                <tr key={u.id} className="border-b border-border hover:bg-surface transition-colors">
                  <td className="py-2 font-mono text-xs">{u.id}</td>
                  <td className="py-2">{u.email}</td>
                  <td className="py-2">{u.name_en}</td>
                  <td className="py-2">{u.name_ar}</td>
                  <td className="py-2">
                    <span className={`text-xs px-2 py-0.5 rounded ${u.role !== 'customer' ? 'bg-primary-dim/30 text-primary' : 'bg-surface text-ink-muted'}`}>
                      {u.role === 'owner' ? i18n.t('Owner') : u.role === 'staff' ? i18n.t('Staff member') : i18n.t('Customer')}
                    </span>
                  </td>
                  {wholesale && <td className="py-2">
                    {u.role === 'customer' && <input
                      type="checkbox"
                      aria-label={`${i18n.t('Wholesale')}: ${u.email}`}
                      checked={!!u.is_wholesale}
                      onChange={() => toggleWholesale(u)}
                      className="scale-125"
                    />}
                  </td>}
                  <td className="py-2">{u.order_count}</td>
                  <td className="py-2 text-xs text-ink-dim">{u.created_at?.slice(0, 10)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </PageState>
      <AdminPagination {...pagination} />
    </div>
  )
}

export default AdminUsers
