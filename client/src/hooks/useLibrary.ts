import { useEffect, useState } from 'react'
import { getLibrary, type LibraryBook } from '../lib/api/library'

// The book page reuses the list the grid loaded, so opening a book shows it at once.
let kept: LibraryBook[] | undefined

/** Published books in staff order. Undefined while loading and null when the list could not load. */
export function useLibrary() {
  const [books, setBooks] = useState<LibraryBook[] | null | undefined>(kept)
  useEffect(() => {
    const ac = new AbortController()
    getLibrary(ac.signal).then(list => { kept = list; setBooks(list) }).catch(() => {
      if (!ac.signal.aborted && !kept) setBooks(null)
    })
    return () => ac.abort()
  }, [])
  return books
}
