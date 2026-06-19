function webpSrc(src: string): string {
  return src.replace(/\.png$/, '.webp')
}

export function Banner({ src, alt }: { src: string; alt: string }) {
  return (
    <section className="relative">
      <picture>
        <source srcSet={webpSrc(src)} type="image/webp" />
        <img src={src} alt={alt} className="w-full h-80 object-cover" loading="lazy" />
      </picture>
    </section>
  )
}
