export function ShopPhoto({ src, alt = '', size = 400, priority = false }: {
  src?: string; alt?: string; size?: number; priority?: boolean
}) {
  if (!src) return <span className="g1-photo-empty" role="img" aria-label={alt || undefined} aria-hidden={!alt || undefined} />
  const resized = src.startsWith('/imgs/') ? src.replace(/\.[^./]+$/, '.webp') : null
  return <picture>
    {resized && <source type="image/webp" srcSet={`${resized}?w=${size} 1x, ${resized}?w=${Math.min(size * 2, 1600)} 2x`} />}
    <img src={src} alt={alt} width={size} height={size} loading={priority ? 'eager' : 'lazy'} fetchPriority={priority ? 'high' : 'auto'} />
  </picture>
}
