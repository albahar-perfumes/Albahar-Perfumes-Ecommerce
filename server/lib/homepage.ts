export type HeroPhoto = { url: string; width: number; height: number }
export type Bilingual = { ar: string; en: string }
export type HeroCrop = { poster: HeroPhoto | null; video: string | null; x: number; y: number; alt?: Bilingual }
export type HeroCaption = { title: string; cta: string; alt: string }
export type HeroDestination = { type: 'house' } | { type: 'all' } | { type: 'product' | 'category'; id: number }
export type HeroTarget = {
  path: string
  product?: { price: number; list_price?: number | null; volume: string | null; has_variants?: boolean }
}
export type HomeOpening = { sections: HomeSection[]; target?: HeroTarget | null }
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
)

export const sectionLimit = 20
export const questionLimit = 20
// Leave room for the revision and request envelope under the 1 MiB JSON limit.
export function pageTooLarge(sections: HomeSection[]) {
  return new TextEncoder().encode(JSON.stringify(sections)).length > 768 * 1024
}
export const houseScent = { ar: 'زعفران دافئ ومسك أبيض', en: 'Warm saffron and white musk' }

// The original page paired its campaign with these questions. Keep the returns
// answer tied to the store setting unless an editor chooses a custom answer.
export function originalSections(content: HomeHero = houseHero): HomeSection[] {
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
        answer: { ar: 'يمكنك التواصل معنا عبر صفحة اتصل بنا، أو عبر الواتساب، أو من خلال حساباتنا على وسائل التواصل الاجتماعي.', en: 'You can contact us through our Contact page, via WhatsApp, or through our social media channels.' } },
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
