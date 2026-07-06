import { useEffect, useState, useMemo } from 'react'
import { useLocale } from '../contexts/LocaleContext'
import { useLingui } from '@lingui/react'
import { getReviews } from '../lib/api'
import type { Review } from '../lib/types'
import { PageState } from './PageState'
import { i18n } from '@lingui/core'

const fallbackReviews = [
  {
    name: 'Faisal A.',
    location: 'Salmiya',
    rating: 5,
    textAr: 'والله ريحة العطر فخمة وتثبت بشكل غير طبيعي! استخدمته يوم كامل وريحة العود ما راحت. بصراحة سعره ممتاز بالنسبة للجودة. يعطيك إحساس بالتميز، كأنه مصمم خصيصًا لك!',
    textEn: 'The scent is luxurious and lasts incredibly long! I used it all day and the oud scent stayed. Honestly, the price is excellent for the quality. It gives a feeling of distinction, as if designed just for you!',
  },
  {
    name: 'Noor A.',
    location: 'Kuwait City',
    rating: 5,
    textAr: 'عطر البحر صار بصراحة عطري المفضل اليومي. ريحته فخمة ودافية، وكل مرة أستخدمه أحد يسألني عنه. وفخور إنه من ماركة محلية!',
    textEn: 'Al Bahar perfume has honestly become my favorite daily scent. It smells luxurious and warm, and every time I wear it someone asks about it. Proud it\'s a local brand!',
  },
  {
    name: 'Latifa M.',
    location: 'Hawally',
    rating: 5,
    textAr: 'استخدمته في مناسبات خاصة والكل سألني عن الريحة! ثابتة وقوية لكن ناعمة في نفس الوقت. من جد، عطر راقٍ ومميز.',
    textEn: 'I used it at special occasions and everyone asked about the scent! It\'s lasting and strong yet soft at the same time. Truly, an elegant and distinctive fragrance.',
  },
  {
    name: 'Abdulrahman K.',
    location: 'Farwaniya',
    rating: 5,
    textAr: 'بصراحة الإحساس كأنه عطر تشتريه من باريس. القارورة أنيقة، ثابت وريحته فاخرة. 10/10 بالنسبة للسعر.',
    textEn: 'Honestly it feels like a perfume you\'d buy in Paris. The bottle is elegant, it lasts, and the scent is luxurious. 10/10 for the price.',
  },
  {
    name: 'Mariam Y.',
    location: 'Jahra',
    rating: 4,
    textAr: 'ريحة حلوة وتثبت زين. عجبني، بس التوصيل أخذ وقت أطول من اللي توقعت. مع هذا يستاهل عشان الجودة.',
    textEn: 'Nice scent and it lasts well. I liked it, though the delivery took longer than I expected. Still worth it for the quality.',
  },
  {
    name: 'Yousuf H.',
    location: 'Mubarak Al-Kabeer',
    rating: 5,
    textAr: 'ريحته تعطي فخامة وثقة، استخدمته في العمل والكل علق عليه. أنصح فيه بشدة وخاصة في الصيف!',
    textEn: 'Its scent gives a sense of luxury and confidence. I wore it to work and everyone commented on it. Highly recommended, especially for summer!',
  },
]

function Stars({ count }: { count: number }) {
  return (
    <div className="flex gap-1" dir="ltr" role="img" aria-label={i18n.t('{count} out of 5 stars', { count })}>
      {Array.from({ length: 5 }, (_, i) => (
        <svg
          key={i}
          className={`w-4 h-4 ${i < count ? 'text-star' : 'text-border'}`}
          fill="currentColor"
          viewBox="0 0 20 20"
        >
          <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
        </svg>
      ))}
    </div>
  )
}

export function CustomerReviews() {
  useLingui()
  const { locale } = useLocale()
  const [reviews, setReviews] = useState<Review[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const ac = new AbortController()
    let mounted = true
    getReviews(undefined, ac.signal).then((r) => {
      if (!mounted) return
      if (r.length > 0) setReviews(r)
    }).catch((e) => {
      if (e?.name === 'AbortError') return
      console.error('CustomerReviews fetch failed', e)
    }).finally(() => {
      if (mounted) setLoading(false)
    })
    return () => { ac.abort(); mounted = false }
  }, [])

  const items = useMemo(() => reviews.length > 0
    ? reviews.filter((r) => r.comment?.trim()).map((r) => ({
        id: r.id,
        name: locale === 'ar' ? r.user_name_ar : r.user_name_en,
        location: '',
        rating: r.rating,
        text: r.comment || '',
      }))
    : fallbackReviews.map((r, i) => ({
        id: `fb-${i}`,
        name: r.name,
        location: r.location,
        rating: r.rating,
        text: locale === 'ar' ? r.textAr : r.textEn,
      })), [reviews, locale])

  if (items.length === 0 && !loading) return null

  return (
    <PageState loading={loading}>
      <section className="max-w-7xl mx-auto px-4 py-12 sm:py-20">
        <h2 className="text-2xl font-semibold font-display text-center mb-16">
          {i18n.t('What Our Customers Say')}
        </h2>
        <div className="grid md:grid-cols-2 gap-10">
          {items.map((review) => (
            <div key={review.id} className="flex flex-col hover:-translate-y-0.5 transition-transform duration-200">
              <Stars count={review.rating} />
              <p className="mt-4 text-base text-ink-muted leading-relaxed italic line-clamp-5">
                &ldquo;{review.text}&rdquo;
              </p>
              <div className="mt-5 flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-primary-dim/30 flex items-center justify-center text-sm font-semibold text-primary">
                  {review.name?.[0] ?? '?'}
                </div>
                <div>
                  <p className="text-sm font-semibold">{review.name}</p>
                  {review.location && <p className="text-xs text-ink-dim">{review.location}</p>}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
    </PageState>
  )
}
