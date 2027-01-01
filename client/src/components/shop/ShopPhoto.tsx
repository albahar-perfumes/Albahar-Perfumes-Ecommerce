import { photoSources } from '../../lib/shopImages'

export function ShopPhoto({ src, alt = '', size = 400, phoneSize, priority = false }: {
  src?: string; alt?: string; size?: number; phoneSize?: number; priority?: boolean
}) {
  if (!src) return <span className="g1-photo-empty" role="img" aria-label={alt || undefined} aria-hidden={!alt || undefined} />
  const sources = photoSources(src, size, phoneSize)
  return <picture>
    {sources.map(({ media, srcSet }) => <source key={srcSet} type="image/webp" media={media} srcSet={srcSet} />)}
    {/* Safari asks for this file before it reads the sources, so it must not be the full photo. */}
    <img src={sources[0]?.srcSet.split(' ')[0] ?? src} alt={alt} width={size} height={size} loading={priority ? 'eager' : 'lazy'} fetchPriority={priority ? 'high' : 'auto'} />
  </picture>
}
