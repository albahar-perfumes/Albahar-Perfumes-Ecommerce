import { getDb } from '../db/index.js'
import type { PublicProduct } from '../routes/products.js'
import { matchMenuPage } from './menu.js'

export type Lang = 'ar' | 'en'
export type Category = { id: number; name_ar: string; name_en: string; slug: string; parent_id: number | null }
type Priced = { price: number | null; list_price?: number | null }

// The app's own wording, from client/src/i18n/ar/messages.po. A test compares the two.
export const arabic = {
  'Home': 'الرئيسية',
  'All products': 'كل المنتجات',
  'Products': 'المنتجات',
  'Saved products': 'المفضلة',
  'Breadcrumb': 'مسار التصفح',
  'Departments': 'أقسام البحر',
  'Choose size': 'اختر الحجم',
  'Sold out': 'نفذ',
  'Sold Out': 'نفد من المخزون',
  'Quantity': 'الكمية',
  'Subtotal': 'المجموع الفرعي',
  'Compare this oil': 'قارن هذا الدهن',
  'Share': 'مشاركة',
  'Save {percent}%': 'خصم {percent}٪',
  'No ratings yet': 'لا توجد تقييمات بعد',
  '{count, plural, one {# review} other {# reviews}}':
    '{count, plural, one {تقييم واحد} two {تقييمان} few {# تقييمات} many {# تقييمًا} other {# تقييم}}',
  'ml': 'مل',
  'g': 'غ',
  'KWD': 'د.ك',
  'Perfumes': 'عطور',
  'Oud oils': 'دهن العود',
  'Bakhoor': 'البخور',
  'Musk oils': 'دهن المسك',
  'Rose oils': 'دهن الورد',
  'Gifts': 'الهدايا',
  'Search results': 'نتائج البحث',
  'Warm saffron and white musk': 'زعفران دافئ ومسك أبيض',
  'You May Also Like': 'قد ينال إعجابك',
  'Browse products': 'تصفح المنتجات',
  'Browse Products': 'تصفح المنتجات',
  'Customer': 'عميل',
  'Return sealed products in their original condition within {days} days of delivery. At the branch, we refund you using your original payment method unless you agree to another one.':
    'يمكن إرجاع المنتجات المغلقة بحالتها الأصلية خلال {days} يومًا من الاستلام. في الفرع، نردّ لك المبلغ بنفس طريقة الدفع، إلا إذا وافقت على طريقة أخرى.',
  'Shop premium perfumes, oud, incense, and musk oils in Kuwait': 'تسوق أفضل العطور والعود والبخور وزيوت المسك في الكويت',
  'Blog': 'المدونة',
  'Our Blog': 'مدونتنا',
  'Back to Blog': 'العودة للمدونة',
  'Latest articles and news from AlBahar Perfumes': 'أحدث المقالات والأخبار من البحر للعطور',
  'Perfume library': 'مكتبة العطور',
  'Books on oud, bakhoor and perfume oils. Read the PDF in a new tab or download it for free without an account.':
    'كتب مجانية عن العود والبخور والزيوت العطرية. يمكنك فتح أي كتاب بصيغة PDF في علامة تبويب جديدة أو تنزيله من دون حساب.',
  'All books': 'كل الكتب',
  'In Arabic': 'بالعربية',
  'In English': 'بالإنجليزية',
  'Read the book': 'اقرأ الكتاب',
  'Download': 'تنزيل',
  'More books': 'كتب أخرى',
  '{size} KB': '{size} كيلوبايت',
  '{size} MB': '{size} ميغابايت',
  'Services': 'الخدمات',
  'Professional perfume compliance and certification services in Kuwait': 'خدمات احترافية للامتثال والشهادات للعطور في الكويت',
  'Perfume calculator': 'حاسبة العطور',
  'Free calculator for perfume makers: formula weights and cost, dilution, alcohol and water, accords and IFRA limits.':
    'حاسبة مجانية لصنّاع العطور: أوزان التركيبة وتكلفتها، والتخفيف، والكحول والماء، ونسب الأكورد، وحدود IFRA.',
  'Contact Us': 'تواصل معنا',
  'Get in touch with {brand} in Kuwait': 'تواصل مع {brand} في الكويت',
  'Terms & Conditions': 'الشروط والأحكام',
  'Privacy policy': 'سياسة الخصوصية',
  'Store policies': 'سياسات المتجر',
  'Not Found': 'غير موجود',
  'Page not found — {brand}': 'الصفحة غير موجودة — {brand}',
  'Page Not Found': 'الصفحة غير موجودة',
  'The link may have changed or the page may have been removed.': 'ربما تغيّر الرابط أو حُذفت الصفحة.',
  'Go Home': 'العودة للرئيسية',
}
export const brand = 'AlBahar Perfumes'

export function translate(lang: Lang, key: keyof typeof arabic, values: Record<string, string | number> = {}) {
  return (lang === 'ar' ? arabic[key] : key).replace(/\{(\w+)\}/g, (_, name: string) => String(values[name]))
}

/** The app's link to the reviews, such as "2 reviews". */
export function reviewCount(lang: Lang, count: number) {
  const forms = new Map([...translate(lang, '{count, plural, one {# review} other {# reviews}}').matchAll(/(\w+) \{([^}]+)\}/g)].map(([, form, words]) => [form, words]))
  return (forms.get(new Intl.PluralRules(lang).select(count)) ?? forms.get('other')!).replace('#', count.toLocaleString(lang))
}

export function text(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}
export function attribute(value: string) { return text(value).replaceAll('"', '&quot;') }
export function scriptJson(data: object) {
  return JSON.stringify(data).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e').replaceAll('&', '\\u0026')
}

export function link(path: string, name: string) { return `<a href="${attribute(path)}">${text(name)}</a>` }
export function paragraphs(value: string | null | undefined) {
  return (value ?? '').split(/\n+/).filter(line => line.trim()).map(line => `<p dir="auto">${text(line.trim())}</p>`).join('')
}
export function priceText({ price, list_price }: Priced) {
  if (price === null) return ''
  const money = (amount: number) => `${amount.toFixed(3)} KWD`
  return `${list_price != null && list_price > price ? `<del dir="ltr">${money(list_price)}</del> ` : ''}<bdi dir="ltr">${money(price)}</bdi>`
}
export function productPath(slug: string, variantId?: number | null) {
  return `/products/${encodeURIComponent(slug)}${variantId ? `?variant=${variantId}` : ''}`
}
export function categoryPath(slug: string) { return `/products?category_slug=${encodeURIComponent(slug)}` }

/** A size with its unit in the shopper's language. Some catalogue values name a product type instead. */
function sizeText(value: string, lang: Lang) {
  if (/^(set|document)$/i.test(value.trim())) return ''
  const [, amount, unit] = value.trim().match(/^((?:\p{Nd}+\s*[×x]\s*)?\p{Nd}+(?:[.٫]\p{Nd}+)?)\s*(ml|مل|gm?|غرام|غ|جم)$/iu) ?? []
  return amount ? `${amount} ${translate(lang, /^(ml|مل)$/i.test(unit) ? 'ml' : 'g')}` : value
}

/** The same facts as the app's ProductCard. */
export function productList(products: PublicProduct[], lang: Lang, heading: 'h2' | 'h3') {
  return `<ul>${products.map(product => {
    const single = !product.has_variants && !product.variant_id
    const size = product[`variant_name_${lang}`] || (single ? product.volume : null)
    const state = !product.in_stock ? translate(lang, 'Sold Out') : size ? sizeText(size, lang) : single ? '' : translate(lang, 'Choose size')
    return `<li><${heading}>${link(productPath(product.slug, product.variant_id), product[`name_${lang}`])}</${heading}>
      ${paragraphs(product[`description_${lang}`])}${state && `<p>${text(state)}</p>`}<p>${priceText(product)}</p></li>`
  }).join('')}</ul>`
}

export function readCategories() {
  return getDb().prepare('SELECT * FROM categories ORDER BY name_ar').all() as Category[]
}
/** The departments under the catalogue, or the fixed six of the homepage. */
export function departments(lang: Lang, home = false) {
  const categories = readCategories()
  const links = home
    ? ([['perfumes', 'Perfumes'], ['oud-oils', 'Oud oils'], ['incense', 'Bakhoor'], ['musk-oils', 'Musk oils'], ['flower-oils', 'Rose oils']] as const)
        .map(([slug, name]) => link(categoryPath(slug), translate(lang, name)))
    : categories.filter(({ slug }) => slug !== 'services' && slug !== 'gifts').map(category => link(categoryPath(category.slug), category[`name_${lang}`]))
  // Like the app, lead to the discovery set until the shop has a Gifts category.
  const gifts = categories.find(({ slug }) => slug === 'gifts')
  const discovery = gifts ? undefined : getDb().prepare("SELECT slug FROM products WHERE sku = 'PERF-DISCOVERY'").pluck().get() as string | undefined
  if (gifts) links.push(link(categoryPath('gifts'), home ? translate(lang, 'Gifts') : gifts[`name_${lang}`]))
  else if (discovery && matchMenuPage(`/products/${discovery}`)) links.push(link(productPath(discovery), translate(lang, 'Gifts')))
  return `<nav aria-label="${translate(lang, 'Departments')}"><ul>${links.map(item => `<li>${item}</li>`).join('')}</ul></nav>`
}

type Crumb = { name: string; to: string }

/** The same path as the app's Breadcrumbs. */
export function trail(lang: Lang, category?: Category, current?: Crumb): Crumb[] {
  const categories = readCategories(), chain: Category[] = []
  let node = category
  while (node && !chain.some(({ id }) => id === node!.id)) {
    chain.unshift(node)
    const parent: number | null = node.parent_id
    node = categories.find(({ id }) => id === parent)
  }
  return [
    { name: translate(lang, 'Home'), to: '/' }, { name: translate(lang, 'All products'), to: '/products' },
    ...chain.map(item => ({ name: item[`name_${lang}`], to: categoryPath(item.slug) })), ...current ? [current] : [],
  ]
}

export function breadcrumbs(lang: Lang, site: string, category?: Category, current?: Crumb) {
  const path = trail(lang, category, current)
  const data = {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: path.map(({ name, to }, i) => ({ '@type': 'ListItem', position: i + 1, name, item: new URL(to, site).href })),
  }
  return `<nav aria-label="${translate(lang, 'Breadcrumb')}"><ol>${path.map(({ name, to }, i) =>
    `<li>${i === path.length - 1 ? `<bdi aria-current="page">${text(name)}</bdi>` : link(to, name)}</li>`).join('')}</ol>
    <script type="application/ld+json">${scriptJson(data)}</script></nav>`
}

/** The page's words and links for search engines and for browsers without JavaScript.
 * The styles hide it from everyone else, and React replaces it, so it never flashes or moves the page. */
export function copy(content: string) { return `<div class="served-copy">${content}</div>` }

type ShopHtml = {
  lang: Lang; site: string; title: string; description?: string | null
  /** The address in canonical links. A page that does not exist has none. */
  path?: string
  image?: string | null
  /** More tags for the head, such as preloads. */
  head?: string
  root: string
  missing?: boolean
}

/** Puts one page into the client's index.html. The client removes the data-served tags once it has added its own.
 * The language on the title tells the client whether they still fit. */
export function fillShell(shell: string, { lang, site, title, description, path, image, head = '', root, missing }: ShopHtml) {
  const words = description && attribute(description)
  const tags = [
    `<title data-served${missing ? '="missing"' : ''} lang="${lang}">${attribute(title)}</title>`, `<meta data-served property="og:title" content="${attribute(title)}" />`,
    ...words ? [`<meta data-served name="description" content="${words}" />`, `<meta data-served property="og:description" content="${words}" />`] : [],
    '<meta data-served property="og:type" content="website" />', `<meta data-served property="og:site_name" content="${brand}" />`,
  ]
  if (path) {
    const url = attribute(site + path), query = path.includes('?')
    tags.push(`<meta data-served property="og:url" content="${url}" />`, `<link data-served rel="canonical" href="${url}" />`,
      ...[['en', 'lang=en'], ['ar', 'lang=ar'], ['x-default', '']].map(([language, choice]) =>
        `<link data-served rel="alternate" hreflang="${language}" href="${url}${choice && (query ? '&amp;' : '?') + choice}" />`))
  }
  if (image) tags.push(`<meta data-served property="og:image" content="${attribute(image)}" />`,
    '<meta data-served name="twitter:card" content="summary_large_image" />', `<meta data-served name="twitter:image" content="${attribute(image)}" />`)
  return shell.replace('<html lang="ar" dir="rtl">', `<html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}">`)
    .replace(/<meta name="description"[^>]*>\s*/, '')
    .replace(/<title>[^<]*<\/title>/, () => [...tags, head].join('\n    '))
    .replace('<div id="root"></div>', () => `<div id="root">${root}</div>`)
}

export function notFound(shell: string, lang: Lang, site: string, root = '') {
  return fillShell(shell, {
    lang, site, title: `${translate(lang, 'Not Found')} — ${brand}`, description: translate(lang, 'Page not found — {brand}', { brand }),
    // The client then keeps this title in both languages, even on a product page that has no title of its own yet.
    missing: true, root: copy(`<h1>${translate(lang, 'Page Not Found')}</h1><p>${translate(lang, 'The link may have changed or the page may have been removed.')}</p>
      <p>${link('/', translate(lang, 'Go Home'))}</p><p>${link('/products', translate(lang, 'Browse Products'))}</p>`) + root,
  })
}
