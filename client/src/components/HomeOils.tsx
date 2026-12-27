import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { useLocale } from '../contexts/LocaleContext'
import { lineFils } from '../lib/pricing'
import { shopImages } from '../lib/shopImages'
import { productUrl } from '../lib/shopNavigation'
import { oilVolume } from '../lib/oilVolume'
import type { Product } from '../lib/types'
import { HomeArrow, HomeChevron, HomeOffer, HomePrice } from './HomeOffer'
import { StoreIcon } from './StoreIcon'
import './home-oils.css'

type Oil = { product: Product; ml: number }

function wearableOil(product: Product): Oil[] {
  const ml = oilVolume(product)
  return ml ? [{ product, ml }] : []
}

function selectOils(groups: Oil[][], saved: number[], requested: number) {
  const oils = groups.flat()
  const first = ['OUD-PRACHIN', 'MUSK-SAFFRON', 'ROSE-ISTANBUL']
  const defaults = groups.map((group, index) => group.find(oil => oil.product.sku === first[index]) ?? group[0])
  const previous = Array.isArray(saved) ? saved.slice(0, 3).map(id => oils.find(oil => oil.product.id === id)) : []
  const selected = [...new Set([...previous, ...defaults, ...oils].filter((oil): oil is Oil => !!oil))].slice(0, 3)
  const extra = oils.find(oil => oil.product.id === requested)
  if (extra && !selected.includes(extra)) selected[selected.length - 1] = extra
  return selected
}

/** Without `groups` it reserves the space of three oils. */
export function HomeOils({ groups, saved, setSaved }: { groups?: Product[][]; saved: number[]; setSaved: (ids: number[]) => void }) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const location = useLocation()
  const [editing, setEditing] = useState<{ draft: Oil[]; index: number | null }>()
  const navigate = useNavigate()
  const dialog = useRef<HTMLDialogElement>(null)
  const params = new URLSearchParams(location.search)
  const requested = Number(params.get('compare'))
  const collections = (groups ?? []).map(group => group.flatMap(wearableOil))
  const oils = collections.flat()
  const selected = selectOils(collections, saved, requested)
  const canChange = oils.length > selected.length
  const name = (p: Product) => locale === 'ar' ? p.name_ar : p.name_en
  const note = (p: Product) => locale === 'ar' ? p.description_ar : p.description_en

  useEffect(() => {
    if (editing && !dialog.current?.open) dialog.current?.showModal()
  }, [editing])

  function choose(next: Oil[]) {
    setSaved(next.map(oil => oil.product.id))
    dialog.current?.close()
    if (params.has('compare')) {
      params.delete('compare')
      void navigate({ search: params.toString(), hash: location.hash }, { replace: true, preventScrollReset: true, state: location.state })
    }
  }

  if (groups && !selected.length) return null
  return <section id="compare" tabIndex={-1} className="home-oils" aria-labelledby="home-oil-title" aria-busy={!groups}>
    <div className="home-wood"><img src="/g1/wood.webp" width="1240" height="698" alt="" loading="lazy" /></div>
    <div className="home-oil-copy">
      <h2 id="home-oil-title">{i18n.t('Oud, musk or rose?')}</h2>
      <p>{i18n.t('Compare each note and the cost per millilitre, even when the bottles differ in size.')}</p>
      {canChange && <button type="button" aria-haspopup="dialog" className="home-line" onClick={event => {
        event.currentTarget.focus({ preventScroll: true })
        setEditing({ draft: selected, index: null })
      }}>{i18n.t('Change oils')} <HomeChevron /></button>}
      {!groups && <span aria-hidden="true" className="home-line invisible">{i18n.t('Change oils')} <HomeChevron /></span>}
    </div>
    {!groups ? <div aria-hidden="true" className="home-specimens">
      {[1, 2, 3].map(i => <article key={i}>
        <div className="home-oil-row">
          <div className="home-oil-photo" />
          <div><h3>&nbsp;<br />&nbsp;</h3><p>&nbsp;<br />&nbsp;</p></div>
        </div>
        <div className="home-unit invisible"><span>&nbsp;</span><button type="button" tabIndex={-1}>&nbsp;</button></div>
      </article>)}
    </div> : <div key="oils" aria-live="polite" className="home-specimens">
      {selected.map(({ product, ml }, index) => {
        const image = shopImages(product.images)[0]
        const unitPrice = Math.round(lineFils(product.price, 1) / ml) / 1000
        return <article key={index}>
          <Link className="home-oil-row" to={productUrl(product.slug, product.single_variant?.id)}>
            <div className="home-oil-photo">{image && <img src={image} alt="" width="95" height="95" loading="lazy" />}</div>
            <div><h3>{name(product)}</h3><p>{note(product)}</p></div>
            <HomeOffer product={{ volume: `${ml} ml`, price: product.price, list_price: product.list_price }} locale={locale} />
            <HomeArrow diagonal />
          </Link>
          <div className="home-unit">
            <span>{i18n.t('Per ml')} ≈ <HomePrice price={unitPrice} /></span>
            {canChange && <button type="button" aria-haspopup="dialog" aria-label={i18n.t('Change {oil}', { oil: name(product) })}
              onClick={event => {
                event.currentTarget.focus({ preventScroll: true })
                setEditing({ draft: selected, index })
              }}>{i18n.t('Change')} <HomeChevron /></button>}
          </div>
        </article>
      })}
    </div>}
    {editing && <dialog ref={dialog} aria-labelledby="home-dialog-title" className="home-dialog" onClose={() => setEditing(undefined)}>
      <div className="home-dialog-title">
        <h3 id="home-dialog-title">{editing.index === null ? i18n.t('Compare oils') : i18n.t('Choose an oil')}</h3>
        <button type="button" aria-label={i18n.t('Close')} onClick={() => dialog.current?.close()}><StoreIcon name="close" /></button>
      </div>
      {editing.index === null ? <>
        {editing.draft.map(({ product, ml }, index) => <label key={index}>
          {i18n.t('Oil {number}', { number: index + 1 })}
          <select value={product.id} onChange={event => {
            const oil = oils.find(o => o.product.id === Number(event.currentTarget.value))
            if (oil) setEditing({ ...editing, draft: editing.draft.with(index, oil) })
          }}>
            {oils.map(({ product: other }) => <option key={other.id} value={other.id}
              disabled={product.id !== other.id && editing.draft.some(o => o.product.id === other.id)}>{name(other)}</option>)}
          </select>
          <span>{ml.toLocaleString(locale)} {i18n.t('ml')} · <HomePrice price={product.price} /></span>
        </label>)}
        <button type="button" className="home-primary" onClick={() => choose(editing.draft)}>{i18n.t('View comparison')}</button>
      </> : <>
        <p>{i18n.t('Replace {oil}', { oil: name(selected[editing.index].product) })}</p>
        {oils.filter(oil => !selected.includes(oil)).map(oil => <button className="home-swap" type="button" key={oil.product.id}
          onClick={() => choose(selected.with(editing.index!, oil))}>
          {name(oil.product)}<span>{oil.ml.toLocaleString(locale)} {i18n.t('ml')} · <HomePrice price={oil.product.price} /></span>
        </button>)}
      </>}
    </dialog>}
  </section>
}
