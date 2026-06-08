export function Banner({ src, alt }: { src: string; alt: string }) {
  return (
    <section className="relative">
      <img src={src} alt={alt} className="w-full h-48 object-cover" loading="lazy" />
    </section>
  )
}
