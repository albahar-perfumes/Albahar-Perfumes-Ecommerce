import { useLingui } from '@lingui/react'
import { Link } from 'react-router-dom'
import { useLocale } from '../contexts/LocaleContext'
import { useCart } from '../contexts/CartContext'
import { shopImages } from '../lib/shopImages'
import type { Product } from '../lib/types'
import { ProductCard } from './ProductCard'
import { HomeArrow, HomeChevron, HomeOffer } from './HomeOffer'
import { StoreIcon } from './StoreIcon'

function openDrawer(button: HTMLButtonElement, id: 'store-menu' | 'store-search') {
  button.focus({ preventScroll: true })
  document.getElementById(id)?.click()
}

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
    <div className="home-shelf" aria-busy={!products}>
      {products ? products.map(product => <ProductCard key={product.id} product={product} heading="h3" />)
        : [1, 2, 3, 4].map(i => <div aria-hidden="true" key={i} className="home-placeholder" />)}
    </div>
  </section>
}

export function HomeDiscovery({ gift, perfumes }: { gift: Product; perfumes: Product[] }) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const path = `/products/${gift.slug}`
  const image = shopImages(gift.images)[0] ?? '/g1/discovery.webp'
  const bottles = ['PERF-SIGNATURE', 'PERF-MYSTERY', 'PERF-JOY', 'PERF-HERITAGE', 'PERF-CULTURE']
    .flatMap(sku => perfumes.filter(product => product.sku === sku))
  return <section id="discovery" className="home-gift" aria-labelledby="home-gift-title" tabIndex={-1}>
    <div className="home-box">
      <img src={image} width="960" height="960" loading="lazy" alt={locale === 'ar' ? gift.name_ar : gift.name_en} />
    </div>
    <div className="home-gift-info">
      <h2 id="home-gift-title">{i18n.t('Discovery Set')}</h2>
      <p>{i18n.t('Try the apple and cardamom of Signature alongside the orange and carnation of Heritage. Five miniatures share the box.')}</p>
      <HomeOffer product={gift} locale={locale} />
      <Link className="home-primary" to={path}>{i18n.t('Inside the set')} <HomeArrow /></Link>
      {bottles.length > 0 && <div className="home-bottles">
        <p>{i18n.t('Explore the full bottles')}</p>
        {bottles.map(bottle => <Link key={bottle.id} to={`/products/${bottle.slug}`}>
          {locale === 'ar' ? bottle.name_ar : bottle.name_en} <HomeArrow diagonal />
        </Link>)}
      </div>}
    </div>
  </section>
}
