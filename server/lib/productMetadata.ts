import { shopSettings } from './settings.js'
import { galleryPhotos, mainPhoto, photoSources } from './shopImages.js'
import { readProductPage, readVariants } from '../routes/products.js'
import {
  attribute, brand, breadcrumbs, copy, fillShell, paragraphs, priceText, productList, productPath, readCategories, scriptJson, text, translate, type Lang,
} from './shopHtml.js'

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

/** Asks early for the file that the client's ProductGallery shows first. */
function photoPreload(images: string | null) {
  const src = galleryPhotos(images)[0]?.src
  if (!src) return []
  const sources = photoSources(src, mainPhoto.size, mainPhoto.phoneSize)
  if (!sources.length) return [`<link rel="preload" as="image" fetchpriority="high" href="${attribute(src)}" />`]
  return sources.map(({ media = '(min-width: 48rem)', srcSet }) =>
    `<link rel="preload" as="image" type="image/webp" fetchpriority="high" media="${media}" imagesrcset="${attribute(srcSet)}" />`)
}

export function firstImage(images: string | null) {
  try {
    const first: unknown = JSON.parse(images ?? '')?.[0]
    return typeof first === 'string' && first ? `/imgs/${encodeURIComponent(first.replace(/\.[^.]+$/, '.webp'))}` : null
  } catch { return null }
}

/** A product page with its words, prices and links, and the data that gives the client its full height at once.
 * The client then refreshes it from the API. Returns null for an unknown product. */
export function productPage(shell: string, { slug, lang, site, path, variants: requested = [] }: {
  slug: string; lang: Lang; site: string; path: string; variants?: string[]
}) {
  const product = readProductPage(slug)
  if (!product) return null
  const variants = readVariants(product.id) as Variant[]
  const { related } = product
  const categories = readCategories()
  const json = scriptJson({ slug, product, variants, categories, settings: shopSettings() })

  // The same size as the client selects for this address.
  const selected = (requested.length === 1 ? variants.find(v => String(v.id) === requested[0]) : undefined) ?? variants.find(v => v.stock > 0) ?? variants[0]
  const offer = selected?.price != null ? selected : product
  const soldOut = !product.in_stock || (selected?.stock ?? product.available_quantity ?? 1) <= 0
  const name = product[`name_${lang}`], description = product[`description_${lang}`]
  const image = firstImage(product.images)
  const metadata = {
    '@context': 'https://schema.org', '@type': 'Product', name, sku: product.sku, description: description?.slice(0, 300), image: image ? site + image : undefined,
    aggregateRating: product.review_count ? { '@type': 'AggregateRating', ratingValue: product.rating_average, reviewCount: product.review_count } : undefined,
    brand: { '@type': 'Brand', name: 'AlBahar Perfumes' },
    offers: offer.price === null ? undefined : { '@type': 'Offer', price: offer.price.toFixed(3), priceCurrency: 'KWD',
      availability: `https://schema.org/${soldOut ? 'OutOfStock' : 'InStock'}`, url: site + productPath(product.slug, selected?.id) },
  }
  const sizes = variants.map(v => `<li>${text(v[`name_${lang}`])} ${priceText(v)}${v.stock > 0 ? '' : ` ${translate(lang, 'Sold out')}`}</li>`)
  // The build puts the stylesheets after the scripts, where a slow connection delays the loading state.
  // They stay after the inline scripts, which wait for stylesheets before them and ask for the app's texts.
  const stylesheet = /<link rel="stylesheet"[^>]*>\s*/g
  const styles = shell.match(stylesheet)?.join('') ?? ''
  return fillShell(shell.replace(stylesheet, '').replace('<script type="module"', script => styles + script), {
    lang, site, path, image: image && site + image,
    title: `${product[`meta_title_${lang}`] || name} — ${brand}`,
    description: (product[`meta_description_${lang}`] || description)?.slice(0, 160),
    head: [
      ...photoPreload(product.images),
      `<script data-served type="application/ld+json">${scriptJson(metadata)}</script>`,
    ].join('\n    '),
    root: loadingState + copy(`${breadcrumbs(lang, site, categories.find(c => c.id === product.category_id), { name, to: productPath(product.slug) })}
      <h1>${text(name)}</h1><p>${priceText(offer)}${soldOut ? ` ${translate(lang, 'Sold out')}` : ''}</p>
      ${sizes.length ? `<h2>${translate(lang, 'Choose size')}</h2><ul>${sizes.join('')}</ul>` : ''}${paragraphs(description)}
      ${related.length ? `<h2>${translate(lang, 'You May Also Like')}</h2>${productList(related, lang, 'h3')}` : ''}`)
      + `<script id="served-product" type="application/json">${json}</script>`,
  })
}
