import { useState } from 'react'
import { getAdminCoupons, createAdminCoupon, updateAdminCoupon, deleteAdminCoupon } from '../../lib/api'
import { formatKWD } from '../../lib/pricing'
import { useLocale } from '../../contexts/LocaleContext'
import { useLingui } from '@lingui/react'
import { Seo } from '../../components/Seo'
import { Input } from '../../components/Input'
import { Button } from '../../components/Button'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { PageState } from '../../components/PageState'
import type { Coupon } from '../../lib/types'
import { i18n } from '@lingui/core'
import { useAdminPage } from '../../hooks/useAdminFetch'
import { AdminPagination } from '../../components/AdminPagination'

export function AdminCoupons() {
  useLingui()
  const { locale } = useLocale()
  const { data: coupons, loading, error: fetchError, reload: load, pagination } = useAdminPage(getAdminCoupons, i18n.t('Load failed'))
  const [actionError, setActionError] = useState('');
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState({ code: '', type: 'percentage' as 'percentage' | 'fixed', value: '', min_order: '0', usage_limit: '', expires_at: '' })
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)

  function createCoupon() {
    if (!form.code || !form.value) return
    setActionError('')
    createAdminCoupon({
      code: form.code,
      type: form.type,
      value: Number(form.value),
      min_order: Number(form.min_order),
      usage_limit: form.usage_limit ? Number(form.usage_limit) : undefined,
      expires_at: form.expires_at || undefined,
    }).then(() => {
      setShowForm(false)
      setForm({ code: '', type: 'percentage', value: '', min_order: '0', usage_limit: '', expires_at: '' })
      load()
    }).catch(e => setActionError(e.message))
  }

  function toggleActive(c: Coupon) {
    setActionError('')
    updateAdminCoupon(c.id, { active: c.active ? 0 : 1 }).then(load).catch((e) => setActionError(e instanceof Error ? e.message : i18n.t('Update failed')))
  }

  function confirmDelete(id: number) {
    setConfirmDeleteId(id)
  }

  return (
    <div>
      <Seo title={i18n.t('Manage Coupons')} />
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-semibold">{i18n.t('Coupons')}</h1>
        <Button onClick={() => setShowForm(!showForm)}>{showForm ? (i18n.t('Cancel')) : (i18n.t('Add Coupon'))}</Button>
      </div>

      {showForm && (
        <div className="p-4 mb-6 rounded-xl border border-neutral-border space-y-3">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Input type="text" placeholder={i18n.t('Code (e.g. WELCOME10)')} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
            <select
              value={form.type}
              onChange={(e) => setForm({ ...form, type: e.target.value as 'percentage' | 'fixed' })}
              className="px-3 py-2 rounded-lg border border-neutral-border bg-white dark:bg-surface-raised text-sm"
            >
              <option value="percentage">{i18n.t('Percentage')}</option>
              <option value="fixed">{i18n.t('Fixed (KWD)')}</option>
            </select>
            <Input type="number" step="0.001" min="0.001" placeholder={i18n.t('Value')} value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />
            <Input type="number" step="0.001" min="0" aria-label={i18n.t('Min order (KWD)')} placeholder={i18n.t('Min order (KWD)')} value={form.min_order} onChange={(e) => setForm({ ...form, min_order: e.target.value })} />
            <Input type="number" placeholder={i18n.t('Usage limit (optional)')} value={form.usage_limit} onChange={(e) => setForm({ ...form, usage_limit: e.target.value })} />
            <Input type="date" placeholder={i18n.t('Expires at')} value={form.expires_at} onChange={(e) => setForm({ ...form, expires_at: e.target.value })} />
          </div>
          <Button onClick={createCoupon}>{i18n.t('Create Coupon')}</Button>
        </div>
      )}

      {actionError && <p role="alert" className="text-destructive mb-3">{actionError}</p>}
      <PageState loading={loading} error={fetchError} empty={!loading && !fetchError && (coupons || []).length === 0}>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-neutral-border text-start">
              <th className="pb-2 font-semibold">{i18n.t('Code')}</th>
              <th className="pb-2 font-semibold">{i18n.t('Type')}</th>
              <th className="pb-2 font-semibold">{i18n.t('Value')}</th>
              <th className="pb-2 font-semibold">{i18n.t('Min Order')}</th>
              <th className="pb-2 font-semibold">{i18n.t('Used')}</th>
              <th className="pb-2 font-semibold">{i18n.t('Expires')}</th>
              <th className="pb-2 font-semibold">{i18n.t('Active')}</th>
              <th className="pb-2 font-semibold">{i18n.t('Actions')}</th>
            </tr>
          </thead>
          <tbody>
            {(coupons || []).map((c) => (
              <tr key={c.id} className="border-b border-neutral-subtle">
                <td className="py-2 font-mono text-xs">{c.code}</td>
                <td className="py-2">{c.type === 'percentage' ? (i18n.t('Percentage')) : (i18n.t('Fixed'))}</td>
                <td className="py-2">{c.type === 'percentage' ? `${c.value}%` : formatKWD(c.value)}</td>
                <td className="py-2">{c.min_order > 0 ? formatKWD(c.min_order) : '—'}</td>
                <td className="py-2">{c.used_count}{c.usage_limit ? ` / ${c.usage_limit}` : ''}</td>
                <td className="py-2">{c.expires_at ? new Date(c.expires_at).toLocaleDateString(locale === 'ar' ? 'ar-KW' : 'en-KW') : '—'}</td>
                <td className="py-2">
                  <button type="button" onClick={() => toggleActive(c)} className={`px-2 py-0.5 rounded-full text-xs font-medium ${c.active ? 'bg-success-subtle text-success' : 'bg-neutral-subtle text-ink-dim'}`}>
                    {c.active ? (i18n.t('Active')) : (i18n.t('Inactive'))}
                  </button>
                </td>
                <td className="py-2">
                  <Button onClick={() => confirmDelete(c.id)} variant="ghost">{i18n.t('Delete')}</Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      </PageState>
      <AdminPagination {...pagination} />
      {confirmDeleteId != null && (
        <ConfirmDialog
          message={i18n.t('Delete this coupon?')}
          onConfirm={() => {
            setActionError('')
            deleteAdminCoupon(confirmDeleteId).then(load).catch(e => setActionError(e.message))
            setConfirmDeleteId(null)
          }}
          onCancel={() => setConfirmDeleteId(null)}
        />
      )}
    </div>
  )
}

export default AdminCoupons
