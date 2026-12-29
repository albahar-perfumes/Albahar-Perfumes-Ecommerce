import { useEffect, useRef, useState } from 'react'
import { useLingui } from '@lingui/react'
import { useLocale } from '../../contexts/LocaleContext'
import { useSettings } from '../../contexts/SettingsContext'
import { holdStill } from '../../lib/holdStill'
import type { ProductDetails } from '../../lib/types'
import { ShopIcon } from './ShopIcon'

function Disclosures({ title, rows }: { title: string; rows: [string | undefined, string | undefined][] }) {
  const visible = rows.filter(([label, body]) => label && body)
  if (!visible.length) return null
  return <section>
    <h2>{title}</h2>
    {visible.map(([label, body], index) => <details key={index} open={index === 0}>
      <summary>{label}<ShopIcon name="plus" /><ShopIcon name="minus" /></summary>
      <p dir="auto">{body}</p>
    </details>)}
  </section>
}

export function ProductInformation({ details = {}, name, description }: {
  details?: ProductDetails; name: string; description?: string
}) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { settings: latest } = useSettings()
  const [settings, setSettings] = useState(latest)
  const box = useRef<HTMLDivElement>(null)
  // Settings can add rows. While this part shows any text on screen they would move what the shopper reads, so they wait.
  useEffect(() => {
    const el = box.current
    if (!el || latest === settings) return
    const observer = new IntersectionObserver(([{ isIntersecting }]) => {
      if (!el.firstElementChild || !isIntersecting) holdStill(el.nextElementSibling, () => setSettings(latest))
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [latest, settings, locale])
  const notes = [
    [i18n.t('Top'), details.top?.[locale]], [i18n.t('Heart'), details.heart?.[locale]], [i18n.t('Base'), details.base?.[locale]],
  ].filter(([, text]) => text)
  return <>
    {notes.length > 0 && <section className="g1-notes">
      <h2>{i18n.t('Fragrance notes')}</h2>
      <dl>{notes.map(([label, text]) => <div key={label}><dt>{label}</dt><dd>{text}</dd></div>)}</dl>
    </section>}
    <div ref={box} className="g1-information" key={locale}>
      <Disclosures title={i18n.t('Product details')} rows={[
        [i18n.t('Description'), description], [i18n.t('Ingredients'), details.ingredients?.[locale]],
        [i18n.t('How to use'), details.usage?.[locale]], [i18n.t('Shipping'), settings?.shipping?.[locale]],
        [i18n.t('Returns and exchanges'), settings?.returns?.[locale]],
      ]} />
      <Disclosures title={i18n.t('Questions about {name}', { name })}
        rows={details.faq?.map(({ question, answer }) => [question[locale], answer[locale]]) ?? []} />
    </div>
  </>
}
