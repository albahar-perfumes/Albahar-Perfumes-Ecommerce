/** Matches the homepage editor, the page list and the campaign and policy page editors. They fill the window without the shop or admin menus. */
export const pageScreen = /^\/admin\/(?:homepage|pages(?:\/[^/]+)?|policies\/[^/]+)$/

/** A preview link keeps its private token after the hash. */
export function isStaffPreview(path: string, hash: string) {
  return pageScreen.test(path) && new URLSearchParams(hash.slice(1)).has('preview')
}
