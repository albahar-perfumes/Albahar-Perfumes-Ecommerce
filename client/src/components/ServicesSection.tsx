import { Link } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'

export function ServicesSection() {
  useLingui()
  return (
    <section className="relative">
      <picture>
        <source srcSet="/imgs/banner-musk.webp" type="image/webp" />
        <img
          src="/imgs/banner-musk.jpg"
          width="1200"
          height="400"
          alt={i18n.t('Perfume compliance services banner')}
          className="w-full h-[280px] sm:h-[350px] md:h-[400px] lg:h-[550px] object-cover"
          loading="eager"
          fetchPriority="high"
        />
      </picture>
      <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
        <div className="text-center text-white px-4">
          <h2 className="text-2xl font-semibold font-display mb-4">
            {i18n.t('Own a perfume brand? Stay globally compliant, effortlessly.')}
          </h2>
          <p className="mb-6 max-w-xl mx-auto text-base leading-relaxed">
            {i18n.t('We don\'t just make perfumes — we help brands like yours meet global standards. Get allergen reports, safety sheets, IFRA certificates, and more in one place.')}
          </p>
          <Link
            to="/services"
            className="inline-block bg-[var(--color-primary-button)] text-white px-8 py-[14px] rounded-md hover:brightness-110 active:scale-[0.98] transition-transform duration-200 ease-out"
          >
            {i18n.t('Explore Compliance Services')}
          </Link>
        </div>
      </div>
    </section>
  )
}
