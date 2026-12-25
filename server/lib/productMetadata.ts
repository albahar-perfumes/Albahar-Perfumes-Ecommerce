import { getDb } from '../db/index.js'
import { getSettings } from './settings.js'
import { publicProducts, readProduct, readVariants, sanitizeProduct } from '../routes/products.js'
import {
  attribute, brand, breadcrumbs, copy, fillShell, paragraphs, priceText, productList, productPath, readCategories, scriptJson, text, translate, type Lang,
} from './shopHtml.js'

type Product = NonNullable<ReturnType<typeof readProduct>> & Record<
  'slug' | 'name_ar' | 'name_en', string> & Record<
  'images' | 'description_ar' | 'description_en' | 'meta_title_ar' | 'meta_title_en' | 'meta_description_ar' | 'meta_description_en', string | null> & {
  price: number | null; list_price: number | null; rating_average: number | null; review_count: number }
type Variant = { id: number; name_ar: string; name_en: string; stock: number; price: number | null; list_price: number | null }

// The client's loading state. It paints as soon as the styles arrive, and React replaces it with the product.
// It fits the screen, so that nobody can scroll before the router takes control of the position.
const loadingState = `<div class="storefront served-loading" style="height:100svh;overflow:hidden" aria-hidden="true">
    <div class="shop-masthead"><div class="shop-masthead-row"></div></div>
    <div class="g1-shop g1-product-loading"><div class="g1-detail">
      <div class="shop-trail"></div>
      <div class="g1-spread"><div class="g1-gallery"><div class="g1-gallery-main"></div></div></div>
    </div></div>
  </div>`

export function firstImage(images: string | null) {
  try {
    const first: unknown = JSON.parse(images ?? '')?.[0]
    return typeof first === 'string' && first ? `/imgs/${encodeURIComponent(first.replace(/\.[^.]+$/, '.webp'))}` : null
  } catch { return null }
}

/** A product page with its words, prices and links, and the data that gives the client its full height at once.
 * The client then refreshes it from the API. Returns null for an unknown product. */
export function productPage(shell: string, { slug, lang, site, path, variant }: {
  slug: string; lang: Lang; site: string; path: string; variant?: unknown
}) {
  const product = readProduct(slug) as Product | null
  if (!product) return null
  const db = getDb()
  const variants = readVariants(product.id) as Variant[]
  // The same products as the client's own request, so that its answer moves nothing.
  const related = (db.prepare(`${publicProducts()} WHERE category_id = ? AND id != ? ORDER BY id DESC LIMIT 4`)
    .all(product.category_id, product.id) as Record<string, unknown>[]).map(sanitizeProduct)
  const categories = readCategories()
  const json = scriptJson({ slug, product, variants, related, categories, settings: getSettings() })

  // The same size as the client selects for this address.
  const selected = variants.find(v => String(v.id) === variant) ?? variants.find(v => v.stock > 0) ?? variants[0]
  const offer = selected?.price != null ? selected : product
  const soldOut = !product.in_stock || (selected?.stock ?? product.available_quantity ?? 1) <= 0
  const name = product[`name_${lang}`], description = product[`description_${lang}`]
  const image = firstImage(product.images)
  const metadata = {
    '@context': 'https://schema.org', '@type': 'Product', name, description: description?.slice(0, 300), image: image ? site + image : undefined,
    aggregateRating: product.review_count ? { '@type': 'AggregateRating', ratingValue: product.rating_average, reviewCount: product.review_count } : undefined,
    brand: { '@type': 'Brand', name: 'Al Bahar Perfumes' },
    offers: offer.price === null ? undefined : { '@type': 'Offer', price: offer.price.toFixed(3), priceCurrency: 'KWD',
      availability: `https://schema.org/${soldOut ? 'OutOfStock' : 'InStock'}`, url: site + productPath(product.slug, selected?.id) },
  }
  const sizes = variants.map(v => `<li>${text(v[`name_${lang}`])} ${priceText(v)}${v.stock > 0 ? '' : ` ${translate(lang, 'Sold out')}`}</li>`)
  return fillShell(shell, {
    lang, site, path, image: image && site + image,
    title: `${product[`meta_title_${lang}`] || name} — ${brand}`,
    description: (product[`meta_description_${lang}`] || description)?.slice(0, 160),
    head: [
      ...image ? [[800, '(width < 768px)'], [1600, '(min-width: 768px)']].map(([width, media]) =>
        `<link rel="preload" as="image" type="image/webp" fetchpriority="high" media="${media}" href="${attribute(image)}?w=${width}" />`) : [],
      `<script data-served type="application/ld+json">${scriptJson(metadata)}</script>`,
    ].join('\n    '),
    root: loadingState + copy(`${breadcrumbs(lang, site, categories.find(c => c.id === product.category_id), { name, to: productPath(product.slug) })}
      <h1>${text(name)}</h1><p>${priceText(offer)}${soldOut ? ` ${translate(lang, 'Sold out')}` : ''}</p>
      ${sizes.length ? `<h2>${translate(lang, 'Choose size')}</h2><ul>${sizes.join('')}</ul>` : ''}${paragraphs(description)}
      ${related.length ? `<h2>${translate(lang, 'You May Also Like')}</h2>${productList(related as unknown as Product[], lang, 'h3')}` : ''}`)
      + `<script id="served-product" type="application/json">${json}</script>`,
  })
}
