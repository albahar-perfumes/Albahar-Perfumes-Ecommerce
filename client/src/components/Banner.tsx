import { Link } from 'react-router-dom'

function webpSrc(src: string): string {
  return src.replace(/\.png$/, '.webp')
}

interface BannerProps {
  src: string
  alt: string
  to?: string
  /** Above-the-fold hero: load eagerly at high priority and preload the image. */
  priority?: boolean
  /** Width descriptor list for the webp source, e.g. "480w, 800w, 1200w". */
  webpSrcSet?: string
  sizes?: string
}

export function Banner({ src, alt, to, priority = false, webpSrcSet, sizes = '100vw' }: BannerProps) {
  const webp = webpSrc(src)
  const img = (
    <picture>
      {webpSrcSet && <source srcSet={webpSrcSet} sizes={sizes} type="image/webp" />}
      <source srcSet={webp} type="image/webp" />
      <img
        src={src}
        alt={alt}
        className="w-full h-80 object-cover"
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : 'auto'}
        width="600"
        height="320"
      />
    </picture>
  )
  return (
    <section className="relative">
      {priority && (
        <link
          rel="preload"
          as="image"
          type="image/webp"
          // eslint-disable-next-line react-dom/no-unstable-list-keys
          imagesrcset={webpSrcSet}
          imagesizes={sizes}
          fetchPriority="high"
        />
      )}
      {to ? <Link to={to}>{img}</Link> : img}
    </section>
  )
}
