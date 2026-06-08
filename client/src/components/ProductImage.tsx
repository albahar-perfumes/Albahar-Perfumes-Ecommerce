import { getFirstImage } from '../lib/images'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'

interface ProductImageProps {
  images: string | null
  alt: string
  className?: string
  soldOut?: boolean
}

export function ProductImage({ images, alt, className = 'w-full h-full object-cover', soldOut }: ProductImageProps) {
  useLingui()
  const imageSrc = getFirstImage(images)
  if (!imageSrc) {
    return (
      <div className="w-full h-full bg-surface flex items-center justify-center p-4 relative" role="img" aria-label={alt}>
        <div className="text-center">
          <svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="mx-auto mb-2 opacity-20" aria-hidden="true">
            <circle cx="12" cy="12" r="10"/>
            <path d="M12 6v6l4 2"/>
          </svg>
          <p className="text-xs text-ink-muted/70 leading-tight line-clamp-3">{alt}</p>
        </div>
      </div>
    )
  }
  return (
    <div className="relative w-full h-full">
      <img src={imageSrc} alt={alt} className={className} loading="lazy" />
      {soldOut && (
        <div className="absolute inset-0 flex items-center justify-center" dir="ltr">
          <span className="bg-black/60 text-white text-[10px] font-bold tracking-[0.15em] px-3 py-1 rounded-full select-none uppercase">
            {i18n.t('Sold Out')}
          </span>
        </div>
      )}
    </div>
  )
}
