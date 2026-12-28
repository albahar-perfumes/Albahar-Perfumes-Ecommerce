import { Link, useParams } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { Seo } from '../components/Seo'
import { Skeleton } from '../components/Skeleton'
import { BookCover, BookLanguage } from '../components/shop/BookCover'
import { ShopIcon } from '../components/shop/ShopIcon'
import { FormError } from '../components/shop/ShopPage'
import { useLocale } from '../contexts/LocaleContext'
import { useLibrary } from '../hooks/useLibrary'
import { bookData, bookFile, bookPath } from '../lib/api/library'
import { fileSize } from '../lib/fileSize'
import { NotFoundPage } from './NotFoundPage'

export function BookPage() {
  const { slug = '' } = useParams()
  // Each visit loads the list again, so a book that staff unpublished since then does not show.
  return <Book key={slug} slug={slug} />
}

function Book({ slug }: { slug: string }) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const books = useLibrary()
  const book = books?.find(b => b.slug === slug)
  const back = <Link to="/library" className="shop-link shop-back"><ShopIcon name="arrow" />{i18n.t('All books')}</Link>

  if (books && !book) return <NotFoundPage />
  if (!book) return <div className="shop-page">
    {back}
    {books === null ? <div className="shop-list"><FormError>{i18n.t('Failed to load data')}</FormError></div> : <>
      <p role="status" className="sr-only">{i18n.t('Loading...')}</p>
      <div className="library-book" aria-hidden="true">
        <div><div className="shop-title-shape"><Skeleton /></div><div className="library-text"><Skeleton /><Skeleton /></div></div>
        <span className="book-cover" />
      </div>
    </>}
  </div>

  const title = book[`title_${locale}`], description = book[`description_${locale}`]
  const file = bookFile(book.slug, locale)
  const siteUrl = import.meta.env.VITE_SITE_URL || 'https://albaharperfumes.com'
  const more = books!.filter(b => b !== book).slice(0, 4)

  return <div className="shop-page">
    <Seo title={title} description={description.replace(/\s+/g, ' ').slice(0, 160)}
      image={book.cover ? `${siteUrl}/imgs/${book.cover}` : undefined} jsonLd={bookData(book, locale, siteUrl)} />
    {back}
    <article className="library-book">
      <div>
        <h1>{title}</h1>
        <p className="library-text">{description}</p>
        <dl className="library-facts">
          <div><dt>{i18n.t('Book language')}</dt><dd>{book.language === 'ar' ? i18n.t('Arabic') : i18n.t('English')}</dd></div>
          <div><dt>{i18n.t('File')}</dt><dd><bdi>PDF</bdi>{locale === 'ar' ? '،' : ','} {fileSize(i18n, book.size)}</dd></div>
        </dl>
        <div className="shop-actions library-actions">
          <a className="shared-button shop-button" data-variant="primary" href={file} target="_blank" rel="noopener">
            {i18n.t('Read the book')}<ShopIcon name="open" /><span className="sr-only">{i18n.t('(opens in a new tab)')}</span>
          </a>
          <a className="shared-button shop-button" data-variant="secondary" href={`${file}&download`} download>
            <ShopIcon name="download" />{i18n.t('Download')} <bdi className="sr-only">{title}</bdi>
          </a>
        </div>
      </div>
      <BookCover cover={book.cover} title={title} lang={locale} size={600} priority />
    </article>
    {more.length > 0 && <section>
      <h2 className="library-more-head">{i18n.t('More books')}</h2>
      <ul className="library-books library-more">{more.map(other => <li key={other.slug}>
        <Link to={bookPath(other.slug)}>
          <BookCover cover={other.cover} title={other[`title_${locale}`]} lang={locale} size={300} />
          <h3>{other[`title_${locale}`]}</h3>
        </Link>
        <BookLanguage book={other} />
      </li>)}</ul>
    </section>}
  </div>
}

export default BookPage
