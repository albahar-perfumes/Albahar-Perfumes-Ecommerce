import { Link } from 'react-router-dom'

function webpSrc(src: string): string {
  return src.replace(/\.png$/, '.webp')
}

export function Banner({ src, alt, to }: { src: string; alt: string; to?: string }) {
  const img = (
    <picture>
      <source srcSet={webpSrc(src)} type="image/webp" />
      <img src={src} alt={alt} className="w-full h-80 object-cover" loading="lazy" width="600" height="320" />
    </picture>
  )
  return (
    <section className="relative">
      {to ? <Link to={to}>{img}</Link> : img}
    </section>
  )
}
