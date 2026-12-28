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
