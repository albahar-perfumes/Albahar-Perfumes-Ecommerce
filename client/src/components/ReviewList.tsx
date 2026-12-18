import { i18n } from '@lingui/core'
import type { Review } from '../lib/types'
import { Stars } from './ReviewForm'
import { EmptyState } from './EmptyState'
import { useLocale } from '../contexts/LocaleContext'

function formatReviewDate(iso: string) {
  const d = new Date(iso)
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

export function ReviewList({ reviews, loading, failed, retrying, onRetry }: {
  reviews: Review[]
  loading: boolean
  failed: boolean
  retrying?: boolean
  onRetry: () => void
}) {
  const { locale } = useLocale()

  if (loading && !reviews.length) {
    return (
      <div className="space-y-4">
        {[1, 2].map((i) => (
          <div key={i} className="bg-surface rounded-lg p-4 animate-pulse">
            <div className="flex items-center gap-3 mb-2">
              <div className="w-8 h-8 rounded-full bg-gray-200" />
              <div className="h-4 bg-gray-200 rounded w-24" />
            </div>
            <div className="h-3 bg-gray-200 rounded w-20 mb-2" />
            <div className="h-4 bg-gray-200 rounded w-3/4" />
          </div>
        ))}
      </div>
    )
  }

  if (!failed && reviews.length === 0) {
    return (
      <EmptyState
        icon={<span className="text-4xl">&#11088;</span>}
        title={i18n.t('No reviews yet')}
        description={i18n.t('Be the first to review this product')}
      />
    )
  }

  return (
    <div className="space-y-4">
      {failed && <EmptyState
        title={i18n.t('Failed to load reviews')}
        ctaText={retrying ? i18n.t('Loading...') : i18n.t('Try Again')}
        ctaBusy={retrying}
        ctaOnClick={onRetry}
      />}
      {reviews.map((review) => {
        const name = locale === 'ar' ? review.user_name_ar : review.user_name_en
        const initial = (name || '?')[0].toUpperCase()

        return (
          <div key={review.id} className="bg-surface rounded-lg p-4">
            <div className="flex items-center gap-3 mb-2">
              <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-primary font-semibold text-sm shrink-0">
                {initial}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium">{name}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <Stars rating={review.rating} />
                  <span className="text-xs text-ink-dim">{formatReviewDate(review.created_at)}</span>
                </div>
              </div>
            </div>
            {review.comment && (
              <p className="text-sm text-ink-dim leading-relaxed">{review.comment}</p>
            )}
          </div>
        )
      })}
    </div>
  )
}
