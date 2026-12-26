import { useLingui } from '@lingui/react'
import { Link } from 'react-router-dom'
import { useLocale } from '../contexts/LocaleContext'
import { useCart } from '../contexts/CartContext'
import { shopImages } from '../lib/shopImages'
import type { Product } from '../lib/types'
import { ProductCard } from './ProductCard'
import { HomeArrow, HomeChevron, HomeOffer } from './HomeOffer'
import { Price } from './Price'
import { SteadyBlock } from './SteadyBlock'
import { StoreIcon } from './StoreIcon'

function openDrawer(button: HTMLButtonElement, id: 'store-menu' | 'store-search') {
  button.focus({ preventScroll: true })
  document.getElementById(id)?.click()
}

// The same boxes as ProductCard with full titles and notes, so the space follows the shopper's text size.
function CardPlaceholder() {
  return <div aria-hidden="true" className="g1-piece">
    <div className="g1-piece-link">
      <div className="g1-piece-photo" />
      <p className="g1-piece-title">&nbsp;<br />&nbsp;</p>
      <p className="g1-piece-notes">&nbsp;<br />&nbsp;<br />&nbsp;</p>
      <div className="g1-piece-facts">&nbsp;</div>
      <div className="g1-piece-price invisible"><Price item={{ price: 10 }} /></div>
    </div>
    <span className="g1-quick invisible" />
  </div>
}

const focusPrefix = 'home-collection:'

export function HomeCollection({ products }: { products?: Product[] }) {
  const { i18n } = useLingui()
  const count = useCart().items.reduce((sum, item) => sum + item.quantity, 0)
  return <section id="collection" className="home-collection" aria-labelledby="home-collection-title">
    <div className="home-heading">
      <h2 id="home-collection-title">{i18n.t('The house collection')}</h2>
      <div className="home-browse">
        <button type="button" aria-haspopup="dialog" onClick={e => openDrawer(e.currentTarget, 'store-menu')}>
          {i18n.t('Browse by department')} <HomeChevron />
        </button>
        <Link className="home-line" to="/products">{i18n.t('View All')} <HomeArrow /></Link>
      </div>
    </div>
    <div className="home-intro">
      <p>{i18n.t('Discover our collection of premium oud, incense, and musk oils.')}</p>
      <div className="home-tools">
        <button type="button" aria-haspopup="dialog" onClick={e => openDrawer(e.currentTarget, 'store-search')}>
          <StoreIcon name="search" /> {i18n.t('Search')}
        </button>
        <Link aria-label={i18n.t('Favourites')} to="/products?saved=1"><StoreIcon name="heart" /></Link>
        <Link aria-label={i18n.t('Cart')} to="/cart"><StoreIcon name="bag" />{count > 0 && count}</Link>
      </div>
    </div>
    <SteadyBlock step={!products}>
      <div className="home-shelf" aria-busy={!products}>
        {products ? products.map(product => <ProductCard key={product.id} product={product} heading="h3" focusPrefix={focusPrefix} reveal />)
          : [1, 2, 3, 4].map(i => <CardPlaceholder key={i} />)}
      </div>
    </SteadyBlock>
  </section>
}

const fullBottles = ['PERF-SIGNATURE', 'PERF-MYSTERY', 'PERF-JOY', 'PERF-HERITAGE', 'PERF-CULTURE']

/** Without `gift` or `perfumes` it reserves the space they take. The bottles wait for `gift`, since the section goes if there is no set. */
export function HomeDiscovery({ gift, perfumes }: { gift?: Product; perfumes?: Product[] }) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const bottles = gift ? fullBottles.flatMap(sku => perfumes?.filter(product => product.sku === sku) ?? []) : []
  return <section id="discovery" className="home-gift" aria-labelledby="home-gift-title" aria-busy={!gift || !perfumes} tabIndex={-1}>
    <div className="home-box">
      {gift ? <img src={shopImages(gift.images)[0] ?? '/g1/discovery.webp'} width="960" height="960" loading="lazy" alt={locale === 'ar' ? gift.name_ar : gift.name_en} />
        : <div />}
    </div>
    <div className="home-gift-info">
      <h2 id="home-gift-title">{i18n.t('Discovery Set')}</h2>
      <p>{i18n.t('Try the apple and cardamom of Signature alongside the orange and carnation of Heritage. Five miniatures share the box.')}</p>
      {gift ? <>
        <HomeOffer product={gift} locale={locale} />
        <Link className="home-primary" to={`/products/${gift.slug}`}>{i18n.t('Inside the set')} <HomeArrow /></Link>
      </> : <div aria-hidden="true" className="invisible">
        <div className="home-offer">&nbsp;</div>
        <span className="home-primary">{i18n.t('Inside the set')} <HomeArrow /></span>
      </div>}
      {!bottles.length && <div aria-hidden="true" className={`home-bottles invisible${gift && perfumes ? ' steady-spare' : ''}`}>
        <p>&nbsp;</p>
        {[1, 2, 3, 4].map(i => <span key={i} />)}
      </div>}
      {bottles.length > 0 && <div className="home-bottles">
        <p>{i18n.t('Explore the full bottles')}</p>
        {bottles.map(bottle => <Link key={bottle.id} to={`/products/${bottle.slug}`}>
          {locale === 'ar' ? bottle.name_ar : bottle.name_en} <HomeArrow diagonal />
        </Link>)}
      </div>}
    </div>
  </section>
}
