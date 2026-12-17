import { getFirstImage, getProductImages } from '../lib/images'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'

interface ProductImageProps {
  images: string | null
  alt: string
  className?: string
  soldOut?: boolean
  width?: number
  height?: number
  priority?: boolean
}

export function ProductImage({ images, alt, className = 'w-full h-full object-cover', soldOut, width = 400, height = 500, priority }: ProductImageProps) {
  useLingui()
  const imageSrc = getFirstImage(images)
  const base = getProductImages(images)[0]?.replace('/imgs/', '')?.split('.')[0] ?? ''
  if (!imageSrc || !base) {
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
      <picture>
        <source srcSet={`/imgs/${base}.webp?w=${width * 2}`} media={`(min-width: 768px)`} type="image/webp" width={width} height={height} />
        <source srcSet={`/imgs/${base}.webp?w=${width}`} type="image/webp" width={width} height={height} />
        <img src={imageSrc} alt={alt} className={className} loading={priority ? 'eager' : 'lazy'} fetchPriority={priority ? 'high' : 'auto'} width={width} height={height} />
      </picture>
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
