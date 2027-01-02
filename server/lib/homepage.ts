import type { LibraryBook } from './library.js'
import { matchMenuPage } from './menu.js'

export type HeroPhoto = { url: string; width: number; height: number }
export type Bilingual = { ar: string; en: string }
export type HeroCrop = { poster: HeroPhoto | null; video: string | null; x: number; y: number; alt?: Bilingual }
export type HeroCaption = { title: string; cta: string; alt: string }
type ProductIdentity = Pick<ProductChoice, 'sku' | 'name_ar' | 'name_en'>
export type HeroDestination = { type: 'house' } | { type: 'all' } | { type: 'category'; id: number }
  | { type: 'product'; id: number; choice?: ProductIdentity }

// As in product editing, a replacement changes the SKU and both names. Allow separate corrections.
export function matchesChoice(choice: ProductIdentity | undefined, product: ProductIdentity) {
  return !!choice && (choice.sku === product.sku || choice.name_ar === product.name_ar || choice.name_en === product.name_en)
}
export type HeroTarget = {
  path: string
  product?: { price: number; list_price?: number | null; volume: string | null; has_variants?: boolean }
}
export type HomeHero = {
  kind: 'still' | 'video'
  desk: HeroCrop
  mobile: HeroCrop | null
  shade: number
  destination: HeroDestination
  ar: HeroCaption
  en: HeroCaption
  text?: Bilingual | null
}

export const houseHero: HomeHero = {
  kind: 'still', desk: { poster: null, video: null, x: 50, y: 50 }, mobile: null,
  destination: { type: 'house' }, shade: 72,
  ar: { title: 'مسك الزعفران', cta: 'اكتشف العطر', alt: 'زجاجة مسك الزعفران أمام قوس مضاء بلون الكهرمان' },
  en: { title: 'Saffron Musk', cta: 'Discover the scent', alt: 'Saffron Musk framed by an amber arch' },
}
export const houseFilm: HomeHero = {
  ...houseHero, kind: 'video',
  desk: { ...houseHero.desk, video: '/g1/saffron.mp4' },
  mobile: { ...houseHero.desk, video: '/g1/saffron-phone.mp4', alt: { ar: houseHero.ar.alt, en: houseHero.en.alt } },
}

export type HomePhoto = HeroPhoto & { alt: Bilingual }
export type Illustrated = { title: Bilingual; desk: HomePhoto | null; mobile: HomePhoto | null }
export type HomeFAQ = { title: Bilingual; items: { question: Bilingual; answer: Bilingual | 'returns' }[] }
export type HomeSection = { hidden: boolean } & (
  | { type: 'hero'; content: HomeHero }
  | { type: 'banner'; content: Illustrated & { cta: Bilingual; destination: HeroDestination } }
  | { type: 'text-image'; content: Illustrated & { text: Bilingual } }
  | { type: 'faq'; content: HomeFAQ }
  | { type: 'product-row'; content: HomeRow }
  | { type: 'reviews'; content: HomeReviews }
  | { type: 'library'; content: HomeLibrary }
)
/** Sections whose whole content staff write in the editor. */
export type WrittenSection = Exclude<HomeSection, { type: 'product-row' | 'reviews' | 'library' }>

// The row keeps every choice, so switching the source and back loses nothing.
export type HomeRow = { title: Bilingual; source: 'chosen' | 'category' | 'sale'; ids: number[]; category: number | null; count: 4 | 8 }
export type HomeReviews = { title: Bilingual; count: 3 | 6 }
export type HomeLibrary = { title: Bilingual; source: 'chosen' | 'latest'; ids: number[]; count: 4 | 8 }
export type RowSource = Omit<HomeRow, 'title'>
/** Products use the public catalogue shape. `path` opens the full category. */
export type RowItems<P> = { products: P[]; total: number; path?: string }
export type HomeReview = {
  id: number; rating: number; comment: string; at: string
  /** First name and last initial. Null when the account name is not clear enough to shorten. */
  name: { ar: string | null; en: string | null }
  product: { name_ar: string; name_en: string; slug: string; images: string | null }
}
export type HomeBook = Pick<LibraryBook, 'slug' | 'title_ar' | 'title_en' | 'language' | 'cover'> & { id: number }
/** A product as staff choose it in a page editor. */
export type ProductChoice = { id: number; sku: string; slug: string; name_ar: string; name_en: string; images: string | null; price: number; in_stock: boolean }
/** `books` holds every published Library book, newest first. */
export type HomeItems<P> = { rows: RowItems<P>[]; reviews: HomeReview[]; reviewCount: number; books: HomeBook[] }

/** What shoppers and staff previews receive: sections with their current products, reviews and books.
 * `place` is the position before empty sections are left out, so it stays the same when an earlier one empties. */
export type HomeView<P> = WrittenSection | ({ hidden: boolean } & (
  | { type: 'product-row'; content: { title: Bilingual; place: number; products: P[]; path?: string } }
  | { type: 'reviews'; content: { title: Bilingual; place: number; reviews: HomeReview[] } }
  | { type: 'library'; content: { title: Bilingual; place: number; books: HomeBook[] } }
))
export type HomeOpening<P> = {
  sections: HomeView<P>[]; target?: HeroTarget | null; search?: PageSearch
  /** The homepage collection, only in the first response. */
  featured?: P[]
}

/** What search engines show for a Page. */
export type PageSearch = { title: Bilingual; description: Bilingual }
export type CampaignPage<P> = HomeOpening<P> & { search: PageSearch }
/** Sent in the first response, so the client can show the page or the 404 without asking again. */
export type CampaignSnapshot<P> = { slug: string; page: CampaignPage<P> | null }

/** Hero and banner buttons follow the same product link rules as the menu. */
export function destinationPath(slug: string) {
  return slug && matchMenuPage(`/products/${slug}`) ? `/products/${encodeURIComponent(slug)}` : null
}

/** The picture shown when someone shares a link to the page. */
export function pageImage<P>(sections: (HomeSection | HomeView<P>)[]) {
  for (const { type, content } of sections) {
    if (type === 'hero' && content.desk.poster) return content.desk.poster.url
    if ((type === 'banner' || type === 'text-image') && content.desk) return content.desk.url
  }
  return '/g1/horizon.webp'
}

/** The books that a library section shows, from every published book, newest first. */
export function sectionBooks({ source, ids, count }: HomeLibrary, books: HomeBook[]) {
  return source === 'latest' ? books.slice(0, count) : ids.flatMap(id => books.filter(book => book.id === id))
}

/** Leaves out hidden sections, and sections whose products, reviews or books are gone. */
export function fillSections<P>(sections: HomeSection[], row: (source: HomeRow) => RowItems<P> | undefined, reviews: HomeReview[], books: HomeBook[]): HomeView<P>[] {
  return sections.flatMap((section, place): HomeView<P>[] => {
    if (section.hidden) return []
    if (section.type === 'product-row') {
      const items = row(section.content)
      return items?.products.length ? [{ ...section, content: { title: section.content.title, place, products: items.products, path: items.path } }] : []
    }
    if (section.type === 'reviews') {
      const shown = reviews.slice(0, section.content.count)
      return shown.length ? [{ ...section, content: { title: section.content.title, place, reviews: shown } }] : []
    }
    if (section.type === 'library') {
      const shown = sectionBooks(section.content, books)
      return shown.length ? [{ ...section, content: { title: section.content.title, place, books: shown } }] : []
    }
    // Keep the editor's original product choice out of page data and previews.
    if ((section.type === 'hero' || section.type === 'banner') && section.content.destination.type === 'product') {
      const { type, id } = section.content.destination
      const view = { ...section }
      view.content = { ...section.content, destination: { type, id } }
      return [view]
    }
    return [section]
  })
}

export const sectionLimit = 20
export const questionLimit = 20
export const rowLimit = 8
// Leave room for the revision and request envelope under the 1 MiB JSON limit.
export function pageTooLarge(sections: HomeSection[]) {
  return new TextEncoder().encode(JSON.stringify(sections)).length > 768 * 1024
}
export const houseScent = { ar: 'زعفران دافئ ومسك أبيض', en: 'Warm saffron and white musk' }

// The original page paired its campaign with these questions. Keep the returns
// answer tied to the store setting unless an editor chooses a custom answer.
export function originalSections(content: HomeHero = houseHero): WrittenSection[] {
  return [{ type: 'hero', hidden: false, content }, { type: 'faq', hidden: false, content: {
    title: { ar: 'الأسئلة الشائعة', en: 'FAQ' },
    items: [
      { question: { ar: 'ما هي أنواع العطور المتوفرة؟', en: 'What types of perfumes do you offer?' },
        answer: { ar: 'نقدم مجموعة واسعة من العطور تشمل دهن العود، والبخور، وزيوت المسك، والزيوت الزهرية. لدينا أيضاً عطور خاصة ومنتجات للامتثال والخدمات المهنية.', en: 'We offer a wide range of perfumes including oud oils, incense, musk oils, and flower oils. We also have signature perfumes and professional compliance services.' } },
      { question: { ar: 'هل تقومون بالتوصيل داخل الكويت؟', en: 'Do you deliver within Kuwait?' },
        answer: { ar: 'نعم، نقوم بالتوصيل داخل دولة الكويت. تختلف أوقات التوصيل حسب الموقع وتوافر المخزون.', en: 'Yes, we deliver within Kuwait. Delivery times may vary based on location and stock availability.' } },
      { question: { ar: 'ما هي طرق الدفع المتاحة؟', en: 'What payment methods are accepted?' },
        answer: { ar: 'نقبل الدفع عبر البوابة الإلكترونية الآمنة من uPayments والتي تدعم بطاقات KNET وفيزا وماستركارد وأبل باي.', en: 'We accept payment through the secure uPayments gateway supporting KNET, Visa, MasterCard, and Apple Pay.' } },
      { question: { ar: 'هل يمكنني إرجاع المنتج؟', en: 'Can I return a product?' }, answer: 'returns' },
      { question: { ar: 'هل لديكم خدمة تصميم عطور خاصة؟', en: 'Do you offer custom perfume design?' },
        answer: { ar: 'نعم، نقدم خدمة تصميم عطور خاصة للأفراد والشركات. يرجى التواصل معنا عبر صفحة الخدمات للمزيد من التفاصيل.', en: 'Yes, we offer custom perfume design services for individuals and businesses. Please contact us via our Services page for more details.' } },
      { question: { ar: 'كيف أتواصل مع خدمة العملاء؟', en: 'How can I contact customer service?' },
        answer: { ar: 'يمكنك مراسلتنا عبر صفحة «تواصل معنا»، أو عبر الواتساب، أو من خلال حساباتنا على وسائل التواصل الاجتماعي.', en: 'You can contact us through our Contact page, via WhatsApp, or through our social media channels.' } },
    ],
  } }]
}

type EditorStamp = { id: number; name_ar: string; name_en: string; at: string }
export type HomepageEditor = {
  revision: number
  draft: HomeSection[] | null
  published: HomeSection[] | null
  updated: EditorStamp | null
  publishedBy: EditorStamp | null
  canRestore: boolean
}
export type PageSummary = Pick<HomepageEditor, 'revision' | 'updated' | 'publishedBy'> & {
  slug: string
  kind: 'home' | 'campaign'
  live: boolean
  search: PageSearch | null
  /** The picture of the draft, or of the published version. Null without sections. */
  image: string | null
}
export type PageEditor = HomepageEditor & PageSummary
