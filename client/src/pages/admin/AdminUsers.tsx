import { useEffect, useState, useCallback } from 'react'
import { getAdminUsers, updateUserWholesale } from '../../lib/api'
import { Seo } from '../../components/Seo'
import { PageState } from '../../components/PageState'
import type { AdminUser } from '../../lib/types'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'

export function AdminUsers() {
  useLingui()
  const [users, setUsers] = useState<AdminUser[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(() => {
    setLoading(true)
    getAdminUsers().then(setUsers).catch((e) => {
      if (e?.name === 'AbortError') return
      setError(e instanceof Error ? e.message : (i18n.t('Failed to load users')))
    }).finally(() => setLoading(false))
  }, [])

  useEffect(() => { load() }, [load])

  function toggleWholesale(u: AdminUser) {
    updateUserWholesale(u.id, !u.is_wholesale).then(load).catch(console.error)
  }

  return (
    <div>
      <Seo title={i18n.t('Manage Users')} />
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">{i18n.t('Users')}</h1>
      </div>

      <PageState loading={loading} error={error}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 text-start">
                <th className="pb-2 font-semibold">{i18n.t('ID')}</th>
                <th className="pb-2 font-semibold">{i18n.t('Email')}</th>
                <th className="pb-2 font-semibold">{i18n.t('Name (EN)')}</th>
                <th className="pb-2 font-semibold">{i18n.t('Name (AR)')}</th>
                <th className="pb-2 font-semibold">{i18n.t('Role')}</th>
                <th className="pb-2 font-semibold">{i18n.t('Wholesale')}</th>
                <th className="pb-2 font-semibold">{i18n.t('Orders')}</th>
                <th className="pb-2 font-semibold">{i18n.t('Joined')}</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-b border-border hover:bg-surface transition-colors">
                  <td className="py-2 font-mono text-xs">{u.id}</td>
                  <td className="py-2">{u.email}</td>
                  <td className="py-2">{u.name_en}</td>
                  <td className="py-2">{u.name_ar}</td>
                  <td className="py-2">
                    <span className={`text-xs px-2 py-0.5 rounded ${u.role === 'admin' ? 'bg-primary-dim/30 text-primary' : 'bg-surface text-ink-muted'}`}>
                      {u.role === 'admin' ? (i18n.t('Admin')) : (i18n.t('Customer'))}
                    </span>
                  </td>
                  <td className="py-2">
                    <input
                      type="checkbox"
                      checked={!!u.is_wholesale}
                      onChange={() => toggleWholesale(u)}
                      className="scale-125"
                    />
                  </td>
                  <td className="py-2">{u.order_count}</td>
                  <td className="py-2 text-xs text-gray-500">{u.created_at?.slice(0, 10)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </PageState>
    </div>
  )
}
