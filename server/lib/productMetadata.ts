import { getDb } from '../db/index.js'
import { catalog } from './pricing.js'
import { getSettings } from './settings.js'
import { publicProducts, readProduct, readVariants, sanitizeProduct } from '../routes/products.js'

// The client's loading state. It paints as soon as the styles arrive, and React replaces it with the product.
// It fits the screen, so that nobody can scroll before the router takes control of the position.
const loadingState = `<div class="storefront" style="height:100svh;overflow:hidden" aria-hidden="true">
    <div class="shop-masthead"><div class="shop-masthead-row"></div></div>
    <div class="g1-shop g1-product-loading"><div class="g1-detail">
      <div class="shop-trail"></div>
      <div class="g1-spread"><div class="g1-gallery"><div class="g1-gallery-main"></div></div></div>
    </div></div>
  </div>`

/** Puts what a product page needs for its full height into the HTML. The client then refreshes it from the API.
 * Returns null for an unknown product. */
export function embedProduct(html: string, slug: string) {
  const product = readProduct(slug)
  if (!product) return null
  const db = getDb()
  // The same products as the client's own request, so that its answer moves nothing.
  const related = db.prepare(`${publicProducts()} WHERE category_id = ? AND id != ? ORDER BY id DESC LIMIT 4`)
    .all(product.category_id, product.id) as Record<string, unknown>[]
  const json = JSON.stringify({
    slug, product, variants: readVariants(product.id), related: related.map(sanitizeProduct),
    categories: db.prepare('SELECT * FROM categories ORDER BY name_ar').all(), settings: getSettings(),
  }).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e').replaceAll('&', '\\u0026')
  return html.replace('<div id="root"></div>', () => `<div id="root">${loadingState}<script id="served-product" type="application/json">${json}</script></div>`)
}

// A sale, approval or deletion can change the product after prerendering.
export function refreshProductMetadata(html: string, slug: string) {
  const row = getDb().prepare(`SELECT current_price, rating_average, review_count FROM ${catalog}
    LEFT JOIN review_totals ON review_totals.product_id = products.id WHERE slug = ?`).get(slug) as
    { current_price: number; rating_average: number | null; review_count: number | null } | undefined
  return html.replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/, (script, json: string) => {
    const product = JSON.parse(json)
    if (product['@type'] !== 'Product') return script
    if (!row) return ''
    product.offers.price = row.current_price.toFixed(3)
    product.aggregateRating = row.review_count
      ? { '@type': 'AggregateRating', ratingValue: row.rating_average, reviewCount: row.review_count }
      : undefined
    return `<script type="application/ld+json" data-prerendered-product>${JSON.stringify(product).replaceAll('<', '\\u003c')}</script>`
  })
}
