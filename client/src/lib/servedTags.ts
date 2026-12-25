/** Removes the search tags of the first response. Call it from a layout effect, when Seo has added tags that follow the language and the route. */
export function removeServedTags() {
  document.querySelectorAll('[data-served]').forEach(tag => tag.remove())
}
