import './served.css'

const servedPath = location.pathname
const missing = document.querySelector('title[data-served=missing]') !== null

/** Whether the server answered this address with "Not Found". */
export function servedAsMissing(pathname: string) { return missing && pathname === servedPath }

/** Whether the search tags of the first response are still in the document and describe this page in this language. */
export function servedTagsMatch(pathname: string, locale: string) {
  return pathname === servedPath && document.querySelector<HTMLElement>('title[data-served]')?.lang === locale
}

/** Removes the search tags of the first response, once Seo has added tags that follow the language and the route.
 * A tag that names an address stays while that page is open in its language, because the client has no copy of it. */
export function removeServedTags() {
  document.querySelectorAll<HTMLElement>('[data-served]').forEach(tag => {
    if (tag.dataset.served !== location.pathname || tag.lang !== document.documentElement.lang) tag.remove()
  })
}
