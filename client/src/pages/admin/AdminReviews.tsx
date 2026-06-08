import { useEffect, useState, useCallback } from 'react'
import { getAdminReviews, deleteAdminReview } from '../../lib/api'
import { useLocale } from '../../contexts/LocaleContext'
import { useLingui } from '@lingui/react'
import { Seo } from '../../components/Seo'
import { Button } from '../../components/Button'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { PageState } from '../../components/PageState'
import type { AdminReview } from '../../lib/types'
import { i18n } from '@lingui/core'

export function AdminReviews() {
  useLingui()
  const { locale } = useLocale()
  const [reviews, setReviews] = useState<AdminReview[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)

  const load = useCallback(() => {
    setLoading(true)
    getAdminReviews().then(setReviews).catch((e) => {
      if (e?.name === 'AbortError') return
      setError(e instanceof Error ? e.message : (i18n.t('Failed to load reviews')))
    }).finally(() => setLoading(false))
  }, [])

  useEffect(() => { load() }, [load])

  function confirmDelete(id: number) {
    setConfirmDeleteId(id)
  }

  return (
    <div>
      <Seo title={i18n.t('Manage Reviews')} />
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">{i18n.t('Reviews')}</h1>
      </div>

      <PageState loading={loading} error={error} empty={!loading && !error && reviews.length === 0} emptyMessage={i18n.t('No reviews yet')}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 text-start">
                <th className="pb-2 font-semibold">{i18n.t('Product')}</th>
                <th className="pb-2 font-semibold">{i18n.t('User')}</th>
                <th className="pb-2 font-semibold">{i18n.t('Rating')}</th>
                <th className="pb-2 font-semibold">{i18n.t('Comment')}</th>
                <th className="pb-2 font-semibold">{i18n.t('Date')}</th>
                <th className="pb-2 font-semibold">{i18n.t('Actions')}</th>
              </tr>
            </thead>
            <tbody>
              {reviews.map((r) => (
                <tr key={r.id} className="border-b border-border hover:bg-surface transition-colors">
                  <td className="py-2 text-sm">{locale === 'ar' ? r.product_name_ar : r.product_name_en}</td>
                  <td className="py-2 text-sm">{locale === 'ar' ? r.user_name_ar : r.user_name_en}</td>
                  <td className="py-2">{'★'.repeat(Math.min(5, r.rating))}{'☆'.repeat(Math.max(0, 5 - r.rating))}</td>
                  <td className="py-2 text-sm max-w-xs truncate">{r.comment || '—'}</td>
                  <td className="py-2 text-xs text-ink-dim">{r.created_at?.slice(0, 10)}</td>
                  <td className="py-2">
                    <Button onClick={() => confirmDelete(r.id)} variant="ghost">{i18n.t('Delete')}</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </PageState>
      {confirmDeleteId != null && (
        <ConfirmDialog
          message={i18n.t('Delete this review?')}
          onConfirm={() => {
            setError('')
            deleteAdminReview(confirmDeleteId).then(load).catch((e) => setError(e instanceof Error ? e.message : (i18n.t('Delete failed'))))
            setConfirmDeleteId(null)
          }}
          onCancel={() => setConfirmDeleteId(null)}
        />
      )}
    </div>
  )
}
