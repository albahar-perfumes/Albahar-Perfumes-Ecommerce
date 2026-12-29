import { i18n } from '@lingui/core'
import type { Review } from '../lib/types'
import { Stars } from './ReviewForm'
import { EmptyState } from './EmptyState'
import { useLocale } from '../contexts/LocaleContext'

// The API sends UTC as "YYYY-MM-DD HH:MM:SS", which browsers read as local time without a zone.
function formatReviewDate(utc: string, locale: string) {
  return new Date(`${utc.replace(' ', 'T')}Z`).toLocaleDateString(locale === 'ar' ? 'ar-KW-u-nu-arab' : 'en-GB', {
    timeZone: 'Asia/Kuwait', year: 'numeric', month: 'short', day: 'numeric',
  })
}

export function ReviewList({ reviews = [] }: { reviews?: Review[] }) {
  const { locale } = useLocale()

  if (reviews.length === 0) {
    return (
      <EmptyState
        icon={<span className="text-4xl">&#11088;</span>}
        title={i18n.t('No reviews yet')}
      />
    )
  }

  return (
    <div className="space-y-4">
      {reviews.map((review) => {
        const name = review.name[locale] ?? i18n.t('Customer')

        return (
          <div key={review.id} className="bg-surface rounded-lg p-4">
            <div className="flex items-center gap-3 mb-2">
              <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-primary font-semibold text-sm shrink-0">
                {name[0]}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium"><bdi>{name}</bdi></p>
                <div className="flex flex-wrap items-center gap-2">
                  <Stars rating={review.rating} />
                  <span className="text-xs text-ink-dim">{formatReviewDate(review.created_at, locale)}</span>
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
