import { useLingui } from '@lingui/react'
import type { BookLanguage as Language, LibraryBook } from '../../lib/api/library'
import './library.css'

/** Every cover has the same 3:4 shape. A photo is cropped to fill it, and a book without one shows its title on a plain cover. */
export function BookCover({ cover, title, lang, alt = '', size = 400, priority = false }: {
  cover: string | null; title: string; lang: Language; alt?: string; size?: number; priority?: boolean
}) {
  if (!cover) return <span className="book-cover book-cover-plain" role={alt ? 'img' : undefined} aria-label={alt || undefined}>
    <span lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'} data-arabic={/\p{Script=Arabic}/u.test(title) || undefined} aria-hidden="true"><span>{title}</span></span>
  </span>
  const src = `/imgs/${cover}`
  return <span className="book-cover">
    <img src={`${src}?w=${size}`} srcSet={`${src}?w=${size} 1x, ${src}?w=${Math.min(size * 2, 1200)} 2x`} alt={alt}
      width={size} height={size * 4 / 3} loading={priority ? 'eager' : 'lazy'} fetchPriority={priority ? 'high' : 'auto'} />
  </span>
}

export function BookLanguage({ book }: { book: Pick<LibraryBook, 'language'> }) {
  const { i18n } = useLingui()
  return <span className="library-language">{book.language === 'ar' ? i18n.t('In Arabic') : i18n.t('In English')}</span>
}
