import { shopSettings } from './settings.js'
import { galleryPhotos, mainPhoto, photoSources } from './shopImages.js'
import { readProductPage, readVariants } from '../routes/products.js'
import {
  attribute, brand, breadcrumbs, copy, fillShell, paragraphs, priceText, productList, productPath, readCategories, reviewCount, scriptJson, text, trail, translate, type Category, type Lang,
} from './shopHtml.js'

type Variant = { id: number; name_ar: string; name_en: string; stock: number; price: number | null; list_price: number | null }

// The star and the space of an arrow from the client's ShopIcon.
const star = '<svg class="g1-icon" width="21" height="21" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2Z"/></svg>'
const icon = '<svg class="g1-icon" width="21" height="21"></svg>'

type Opening = {
  product: NonNullable<ReturnType<typeof readProductPage>>; variants: Variant[]; selected?: Variant; soldOut: boolean
  offer: Pick<Variant, 'price' | 'list_price'>; category?: Category; announcement: ReturnType<typeof shopSettings>['announcement']
}

/** The top of the client's ProductPage, with the same classes and words. It paints as soon as the styles arrive, and React
 * replaces it with the same photo, name and price in the same place. It shows no buttons, because nothing works yet.
 * It fits the screen, so that nobody can scroll before the router takes control of the position.
 * It has both languages, because only the browser knows which one the shopper saved. Screen readers wait for the app. */
function opening({ product, variants, selected, soldOut, offer, category, announcement }: Opening) {
  const both = (words: (lang: Lang) => string) => words('ar') + words('en')
  const [photo, ...more] = galleryPhotos(product.images)
  const { price, list_price } = offer
  const discount = price !== null && list_price && list_price > price ? Math.round((1 - price / list_price) * 100) : 0
  const reviews = product.review_count
  const stock = selected?.stock ?? product.available_quantity
  // A wide screen centers the photo beside everything down to the Share button. These hidden words wrap like the client's, so they take the same height.
  const rest = (lang: Lang) => {
    const row = (...links: string[]) => links.map(words => `<a class="g1-text-link">${words}</a>`).join('')
    const compare = category && ['oud-oils', 'flower-oils', 'musk-oils'].includes(category.slug) && variants.length <= 1
    return `<div style="visibility:hidden">
            ${variants.length ? `<fieldset class="g1-sizes"><legend>&nbsp;</legend>${variants.map(v =>
              `<button disabled><span>${text(v[`name_${lang}`])}</span>${v.stock > 0 ? '' : `<small>${translate(lang, 'Sold out')}</small>`}</button>`).join('')}</fieldset>` : ''}
            <div class="g1-choice"><div>${translate(lang, 'Quantity')}<div class="g1-quantity"><button disabled></button><output>1</output><button disabled></button></div></div>
              <div>${translate(lang, 'Subtotal')}${priceText({ price })}</div></div>
            <div class="g1-purchase-actions">${row('')}</div>${!soldOut && stock === 1 ? '<p class="g1-limit"></p>' : ''}<div class="g1-product-chat">${row('&nbsp;')}</div>
            <div class="g1-detail-actions">${row(...compare ? [`${translate(lang, 'Compare this oil')} ${icon}`] : [], `${text(category?.[`name_${lang}`] || translate(lang, 'Products'))} ${icon}`, translate(lang, 'Share'))}</div>
          </div>`
  }
  return `<div class="storefront served-loading" style="height:100svh;overflow:hidden" aria-hidden="true">
    ${announcement.enabled ? both(lang => `<div class="bg-surface text-center break-words" lang="${lang}"><p class="p-3${announcement.link && ' underline'}">${text(announcement[lang])}</p></div>`) : ''}
    <div class="shop-masthead"><div class="shop-masthead-row"></div></div>
    <main><div class="g1-shop"><div class="g1-detail">
      <nav class="shop-trail">${both(lang => `<ol lang="${lang}">${trail(lang, category, { name: product[`name_${lang}`], to: '' }).map(({ name }, i, { length }) =>
        `<li>${i ? '<span>/</span>' : ''}${i === length - 1 ? `<bdi aria-current="page">${text(name)}</bdi>` : `<a><bdi>${text(name)}</bdi></a>`}</li>`).join('')}</ol>`)}</nav>
      <div class="g1-spread">
        <div class="g1-gallery">
          <div class="g1-gallery-main">${photo ? `<picture>${photoSources(photo.src, mainPhoto.size, mainPhoto.phoneSize).map(({ media, srcSet }) =>
            `<source type="image/webp"${media ? ` media="${media}"` : ''} srcset="${attribute(srcSet)}">`).join('')}<img src="${attribute(photo.src)}" alt="" fetchpriority="high"></picture>` : ''}</div>
          ${more.length ? `<div class="g1-thumbnails">${'<button disabled></button>'.repeat(more.length + 1)}</div>` : ''}
        </div>
        ${both(lang => {
          const description = product[`description_${lang}`]
          return `<div class="g1-purchase" lang="${lang}">
          <div class="g1-identity"><p class="g1-shop-title">${text(product[`name_${lang}`])}</p>
            <p class="g1-specs">${text([product.concentration, product.origin, !selected && product.volume].filter(Boolean).join(' · '))}</p></div>
          ${description && description.length <= 180 ? `<p class="g1-intro" dir="auto">${text(description)}</p>` : ''}
          <div class="g1-rating">${reviews ? `${star}<strong>${(product.rating_average ?? 0).toFixed(1)}</strong><a>${reviewCount(lang, reviews)}</a>` : `<a>${translate(lang, 'No ratings yet')}</a>`}</div>
          <div class="g1-offer"><span class="inline-flex flex-wrap items-baseline gap-x-2">${priceText(offer).replace('<del', '<del class="font-normal text-sm"')}</span>
            ${discount ? `<span>${translate(lang, 'Save {percent}%', { percent: discount.toLocaleString(lang) })}</span>` : ''}</div>
          ${rest(lang)}
        </div>`
        })}
      </div>
    </div></div></main>
  </div>`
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
  const settings = shopSettings()
  const json = scriptJson({ slug, product, variants, categories, settings })
  const category = categories.find(c => c.id === product.category_id)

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
      `<script data-served type="application/ld+json">${scriptJson(metadata)}</script>`,
    ].join('\n    '),
    root: opening({ product, variants, selected, soldOut, offer, category, announcement: settings.announcement }) + copy(`${breadcrumbs(lang, site, category, { name, to: productPath(product.slug) })}
      <h1>${text(name)}</h1><p>${priceText(offer)}${soldOut ? ` ${translate(lang, 'Sold out')}` : ''}</p>
      ${sizes.length ? `<h2>${translate(lang, 'Choose size')}</h2><ul>${sizes.join('')}</ul>` : ''}${paragraphs(description)}
      ${related.length ? `<h2>${translate(lang, 'You May Also Like')}</h2>${productList(related, lang, 'h3')}` : ''}`)
      + `<script id="served-product" type="application/json">${json}</script>`,
  })
}
