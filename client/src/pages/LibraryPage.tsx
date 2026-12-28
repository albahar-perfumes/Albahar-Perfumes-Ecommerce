import { Link } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { Seo } from '../components/Seo'
import { Skeleton } from '../components/Skeleton'
import { BookCover, BookLanguage } from '../components/shop/BookCover'
import { FormError, PageHead } from '../components/shop/ShopPage'
import { useLocale } from '../contexts/LocaleContext'
import { useLibrary } from '../hooks/useLibrary'
import { bookPath } from '../lib/api/library'

export function LibraryPage() {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const books = useLibrary()
  const title = i18n.t('Perfume library')
  const intro = i18n.t('Books on oud, bakhoor and perfume oils. Read the PDF in a new tab or download it for free without an account.')

  return <div className="shop-page">
    <Seo title={title} description={intro} />
    <PageHead title={title} intro={intro} />
    {books === null ? <div className="shop-list"><FormError>{i18n.t('Failed to load data')}</FormError></div>
      : !books ? <>
        <p role="status" className="sr-only">{i18n.t('Loading...')}</p>
        <ul className="library-books" aria-hidden="true">{[1, 2, 3].map(i => <li key={i}><span className="book-cover" /><h2><Skeleton /></h2><p><Skeleton /></p></li>)}</ul>
      </> : !books.length ? <p role="status" className="shop-list">{i18n.t('No books yet')}</p>
      : <ul className="library-books">{books.map((book, i) => <li key={book.slug}>
        <Link to={bookPath(book.slug)}>
          <BookCover cover={book.cover} title={book[`title_${locale}`]} lang={locale} priority={i < 3} />
          <h2>{book[`title_${locale}`]}</h2>
        </Link>
        <BookLanguage book={book} />
        <p>{book[`description_${locale}`]}</p>
      </li>)}</ul>}
  </div>
}

export default LibraryPage
