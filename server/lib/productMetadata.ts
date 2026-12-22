import { getDb } from '../db/index.js'
import { catalog } from './pricing.js'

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
