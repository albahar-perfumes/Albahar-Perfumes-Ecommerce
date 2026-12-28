import { useEffect, useId, useLayoutEffect, useRef, useState, type ComponentProps } from 'react'
import { useLingui } from '@lingui/react'
import { Link, useLocation } from 'react-router-dom'
import type { Illustrated } from '../../../server/lib/homepage'
import type { HomeReview, HomeViewSection } from '../lib/api/homepage'
import { bookPath } from '../lib/api/library'
import { shopImages } from '../lib/shopImages'
import { productUrl, rememberShopLink, restoreShopFocus } from '../lib/shopNavigation'
import { HeroAction, HomeHeroView } from './HomeHeroView'
import { FAQ } from './FAQ'
import { HomeArrow } from './HomeOffer'
import { ProductCard } from './ProductCard'
import { Stars } from './ReviewForm'
import { BookCover, BookLanguage } from './shop/BookCover'
import { ShopPhoto } from './shop/ShopPhoto'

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

// Back loads the homepage again, so return the shopper to the link they opened.
function ReturnLink({ control, ...props }: ComponentProps<typeof Link> & { control: string }) {
  const { key } = useLocation()
  const link = useRef<HTMLAnchorElement>(null)
  useEffect(() => restoreShopFocus(link.current, key, control, true), [key, control])
  return <Link {...props} ref={link} onClick={event => rememberShopLink(event, key, control)} />
}

type Content<T extends HomeViewSection['type']> = Extract<HomeViewSection, { type: T }>['content']

function ProductRow({ content, locale, preview }: { content: Content<'product-row'>; locale: 'ar' | 'en'; preview?: boolean }) {
  const { i18n } = useLingui()
  const id = useId()
  const { products, path, title, place } = content
  const focusPrefix = `home-row-${place}:`
  return <section className="home-collection home-row" data-few={products.length < 3 ? products.length : undefined} aria-labelledby={id} inert={preview}>
    <div className="home-heading">
      <h2 id={id}>{title[locale]}</h2>
      {path && <ReturnLink control={`${focusPrefix}all`} className="home-line" to={path}>{i18n.t('View All')} <HomeArrow /></ReturnLink>}
    </div>
    <div className="g1-product-grid">{products.map(product => <ProductCard key={product.id} product={product} heading="h3"
      variantId={product.variant_id} size={product[`variant_name_${locale}`]} focusPrefix={focusPrefix} reveal />)}</div>
  </section>
}

function Review({ review, locale, focusPrefix }: { review: HomeReview; locale: 'ar' | 'en'; focusPrefix: string }) {
  const { i18n } = useLingui()
  const { product } = review
  const date = new Date(review.at).toLocaleDateString(locale === 'ar' ? 'ar-KW-u-nu-arab' : 'en-GB', { month: 'long', year: 'numeric', timeZone: 'Asia/Kuwait' })
  return <li>
    <Stars rating={review.rating} size="sm" />
    <blockquote dir="auto">{review.comment}</blockquote>
    <div className="home-review-by">
      <p><strong><bdi>{review.name[locale] ?? i18n.t('Customer')}</bdi></strong> <time dateTime={review.at}>{date}</time></p>
      <ReturnLink control={focusPrefix + review.id} to={productUrl(product.slug)} state={{ shopBack: true }}>
        <ShopPhoto src={shopImages(product.images)[0]} size={56} /><span>{product[`name_${locale}`]}</span>
      </ReturnLink>
    </div>
  </li>
}

function Reviews({ content, locale, preview }: { content: Content<'reviews'>; locale: 'ar' | 'en'; preview?: boolean }) {
  const id = useId()
  return <section className="home-reviews" aria-labelledby={id} inert={preview}>
    <div className="home-heading"><h2 id={id}>{content.title[locale]}</h2></div>
    <ul data-count={content.reviews.length}>{content.reviews.map(review => <Review key={review.id} review={review} locale={locale} focusPrefix={`home-reviews-${content.place}:`} />)}</ul>
  </section>
}

function Library({ content, locale, preview }: { content: Content<'library'>; locale: 'ar' | 'en'; preview?: boolean }) {
  const { i18n } = useLingui()
  const id = useId()
  const { books, title, place } = content
  const focusPrefix = `home-library-${place}:`
  return <section className="home-collection home-row" data-few={books.length < 3 ? books.length : undefined} aria-labelledby={id} inert={preview}>
    <div className="home-heading">
      <h2 id={id}>{title[locale]}</h2>
      <ReturnLink control={`${focusPrefix}all`} className="home-line" to="/library">{i18n.t('All books')} <HomeArrow /></ReturnLink>
    </div>
    <ul className="library-books library-more home-books">{books.map(book => <li key={book.id}>
      <ReturnLink control={focusPrefix + book.id} to={bookPath(book.slug)}>
        <BookCover cover={book.cover} title={book[`title_${locale}`]} lang={locale} />
        <h3>{book[`title_${locale}`]}</h3>
      </ReturnLink>
      <BookLanguage book={book} />
    </li>)}</ul>
  </section>
}

type Props = Omit<ComponentProps<typeof HomeHeroView>, 'hero'> & { section: HomeViewSection }

export function HomeSectionView({ section, ...props }: Props) {
  const { locale } = props
  if (section.hidden) return null
  if (section.type === 'hero') return <HomeHeroView hero={section.content} {...props} />
  if (section.type === 'faq') return <FAQ content={section.content} locale={locale} />
  if (section.type === 'product-row') return <ProductRow content={section.content} locale={locale} preview={props.preview} />
  if (section.type === 'reviews') return <Reviews content={section.content} locale={locale} preview={props.preview} />
  if (section.type === 'library') return <Library content={section.content} locale={locale} preview={props.preview} />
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
