import { photoSources } from '../../lib/shopImages'

export function ShopPhoto({ src, alt = '', size = 400, phoneSize, priority = false }: {
  src?: string; alt?: string; size?: number; phoneSize?: number; priority?: boolean
}) {
  if (!src) return <span className="g1-photo-empty" role="img" aria-label={alt || undefined} aria-hidden={!alt || undefined} />
  return <picture>
    {photoSources(src, size, phoneSize).map(({ media, srcSet }) => <source key={srcSet} type="image/webp" media={media} srcSet={srcSet} />)}
    <img src={src} alt={alt} width={size} height={size} loading={priority ? 'eager' : 'lazy'} fetchPriority={priority ? 'high' : 'auto'} />
  </picture>
}
