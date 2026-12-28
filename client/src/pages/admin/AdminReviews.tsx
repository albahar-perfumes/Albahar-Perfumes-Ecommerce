import { useState } from 'react'
import { getAdminReviews, approveAdminReview, deleteAdminReview } from '../../lib/api'
import { useLocale } from '../../contexts/LocaleContext'
import { useLingui } from '@lingui/react'
import { Seo } from '../../components/Seo'
import { Button } from '../../components/Button'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { PageState } from '../../components/PageState'
import { i18n } from '@lingui/core'
import { useAdminPage } from '../../hooks/useAdminFetch'
import { shopDate } from '../../lib/shopDate'
import { AdminPagination } from '../../components/AdminPagination'

export function AdminReviews() {
  useLingui()
  const { locale } = useLocale()
  const { data: reviews, loading, error, reload: load, pagination } = useAdminPage(getAdminReviews, i18n.t('Failed to load reviews'))
  const [actionError, setActionError] = useState<'approve' | 'delete' | null>(null)
  const [approving, setApproving] = useState(false)
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)

  async function approve(id: number) {
    setApproving(true)
    setActionError(null)
    try {
      await approveAdminReview(id)
      load()
    } catch {
      setActionError('approve')
    } finally {
      setApproving(false)
    }
  }

  return (
    <div>
      <Seo title={i18n.t('Manage Reviews')} />
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-semibold">{i18n.t('Reviews')}</h1>
      </div>

      {actionError && <p role="alert" className="text-destructive">{actionError === 'approve'
        ? i18n.t('Could not approve the review. Try again.') : i18n.t('Delete failed')}</p>}
      <PageState loading={loading} error={error} empty={!loading && !error && (reviews || []).length === 0} emptyMessage={i18n.t('No reviews yet')}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-neutral-border text-start">
                <th className="pb-2 font-semibold">{i18n.t('Product')}</th>
                <th className="pb-2 font-semibold">{i18n.t('User')}</th>
                <th className="pb-2 font-semibold">{i18n.t('Rating')}</th>
                <th className="pb-2 font-semibold">{i18n.t('Comment')}</th>
                <th className="pb-2 font-semibold">{i18n.t('Date')}</th>
                <th className="pb-2 font-semibold">{i18n.t('Status')}</th>
                <th className="pb-2 font-semibold">{i18n.t('Actions')}</th>
              </tr>
            </thead>
            <tbody>
              {(reviews || []).map((r) => (
                <tr key={r.id} className="border-b border-border hover:bg-surface transition-colors">
                  <td className="py-2 text-sm">{locale === 'ar' ? r.product_name_ar : r.product_name_en}</td>
                  <td className="py-2 text-sm">{locale === 'ar' ? r.user_name_ar : r.user_name_en}</td>
                  <td className="py-2">{'★'.repeat(Math.min(5, r.rating))}{'☆'.repeat(Math.max(0, 5 - r.rating))}</td>
                  <td className="py-2 text-sm max-w-xs wrap-anywhere" dir="auto">{r.comment}</td>
                  <td className="py-2 text-xs text-ink-dim">{r.created_at && shopDate(r.created_at, locale)}</td>
                  <td className="py-2">{r.approved ? i18n.t('Approved') : i18n.t('Pending approval')}</td>
                  <td className="py-2">
                    <div className="flex items-center gap-3">
                      {!r.approved && <Button className="min-h-11 text-primary-text" disabled={approving} onClick={() => approve(r.id)} variant="ghost">{i18n.t('Approve')}</Button>}
                      <Button className="min-h-11" disabled={approving} onClick={() => setConfirmDeleteId(r.id)} variant="ghost">{i18n.t('Delete')}</Button>
                    </div>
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
          message={i18n.t('Delete this review?')}
          onConfirm={() => {
            setActionError(null)
            deleteAdminReview(confirmDeleteId).then(load).catch(() => setActionError('delete'))
            setConfirmDeleteId(null)
          }}
          onCancel={() => setConfirmDeleteId(null)}
        />
      )}
    </div>
  )
}

export default AdminReviews
