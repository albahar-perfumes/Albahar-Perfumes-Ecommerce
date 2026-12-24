import { useLayoutEffect, useState, type ComponentProps } from 'react'
import type { HomeSection, Illustrated } from '../../../server/lib/homepage'
import { HeroAction, HomeHeroView } from './HomeHeroView'
import { FAQ } from './FAQ'

function Illustration({ content, locale }: { content: Illustrated; locale: 'ar' | 'en' }) {
  const [node, setNode] = useState<HTMLPictureElement | null>(null)
  const [phone, setPhone] = useState(false)
  useLayoutEffect(() => {
    const media = node?.ownerDocument.defaultView?.matchMedia('(max-width: 660px)')
    if (!media) return
    const sync = () => setPhone(media.matches)
    sync()
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [node])
  const { desk, mobile } = content
  if (!desk) return null
  return <picture ref={setNode}>
    {mobile && <source media="(max-width: 660px)" srcSet={mobile.url} width={mobile.width} height={mobile.height} />}
    <img src={desk.url} width={desk.width} height={desk.height} alt={(phone && mobile ? mobile : desk).alt[locale]} />
  </picture>
}

type Props = Omit<ComponentProps<typeof HomeHeroView>, 'hero'> & { section: HomeSection }

export function HomeSectionView({ section, ...props }: Props) {
  const { locale } = props
  if (section.hidden) return null
  if (section.type === 'hero') return <HomeHeroView hero={section.content} {...props} />
  if (section.type === 'faq') return <FAQ content={section.content} locale={locale} />
  const { content } = section
  return <section className={`home-feature home-${section.type}`} aria-label={content.title[locale]}>
    <Illustration content={content} locale={locale} />
    <div className="home-gift-info">
      <h2>{content.title[locale]}</h2>
      {'text' in content ? <p>{content.text[locale]}</p> :
        <HeroAction banner destination={content.destination} cta={content.cta[locale]} locale={locale} />}
    </div>
  </section>
}
