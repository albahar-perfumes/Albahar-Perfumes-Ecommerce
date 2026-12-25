import './served.css'

/** Removes the search tags of the first response, once Seo has added tags that follow the language and the route.
 * Tags that name an address stay while it is open, because the client has no copy of them. */
export function removeServedTags() {
  document.querySelectorAll<HTMLElement>('[data-served]').forEach(tag => {
    if (tag.dataset.served !== location.pathname) tag.remove()
  })
}
