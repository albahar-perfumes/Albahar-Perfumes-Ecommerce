// The app imports this file too, so keep it free of server dependencies.
export const bookDescriptionLimit = 600
export const coverLimit = 8 * 1024 * 1024

export type BookLanguage = 'ar' | 'en'

/** A published Library book. `language` is the language the book is written in. */
export type LibraryBook = Record<'slug' | 'title_ar' | 'title_en' | 'description_ar' | 'description_en', string> & {
  language: BookLanguage
  /** A file name in /imgs. A book without one shows its title on a plain cover. */
  cover: string | null
  size: number
}

/** The staff list is in library order. */
export type AdminBook = LibraryBook & { id: number; published: boolean }

export type BookChange = Partial<Omit<LibraryBook, 'slug' | 'size'> & { published: boolean }>

export function bookPath(slug: string) { return `/library/${encodeURIComponent(slug)}` }
export function bookFile(slug: string, lang: BookLanguage) { return `/documents/library/${encodeURIComponent(slug)}?lang=${lang}` }

/** The Book structured data of a book page. The server sends it with the page, and the app adds it again after it moves to another book. */
export function bookData(book: LibraryBook, lang: BookLanguage, site: string) {
  return {
    '@context': 'https://schema.org', '@type': 'Book', name: book[`title_${lang}`], description: book[`description_${lang}`],
    ...book.cover && { image: `${site}/imgs/${book.cover}` }, url: site + bookPath(book.slug),
    inLanguage: book.language, bookFormat: 'https://schema.org/EBook', isAccessibleForFree: true,
    publisher: { '@type': 'Organization', name: 'Al Bahar Perfumes' },
    encoding: { '@type': 'MediaObject', encodingFormat: 'application/pdf', contentUrl: site + bookFile(book.slug, lang) },
  }
}
