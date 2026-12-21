export type HeroPhoto = { url: string; width: number; height: number }
export type HeroCrop = { poster: HeroPhoto | null; video: string | null; x: number; y: number }
export type HeroCaption = { title: string; cta: string; alt: string }
export type HeroDestination = { type: 'house' } | { type: 'all' } | { type: 'product' | 'category'; id: number }
export type HeroTarget = {
  path: string
  product?: { price: number; list_price?: number | null; volume: string | null; has_variants?: boolean }
}
export type HomeOpening = { hero: HomeHero; target: HeroTarget | null }
export type HomeHero = {
  kind: 'still' | 'video'
  desk: HeroCrop
  mobile: HeroCrop | null
  shade: number
  destination: HeroDestination
  ar: HeroCaption
  en: HeroCaption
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
  mobile: { ...houseHero.desk, video: '/g1/saffron-phone.mp4' },
}

type EditorStamp = { id: number; name_ar: string; name_en: string; at: string }
export type HomepageEditor = {
  revision: number
  draft: HomeHero | null
  published: HomeHero | null
  updated: EditorStamp | null
  publishedBy: EditorStamp | null
  canRestore: boolean
}
