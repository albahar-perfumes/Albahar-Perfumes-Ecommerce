import { policySlugs, policyTitles } from './policies.js'

export type MenuLink = { ar: string; en: string; url: string }
export type MenuGroup = { ar: string; en: string; items: MenuLink[] }
export type MenuTree = Record<'header' | 'mega' | 'footer', MenuGroup[]>
export type MenuEditor = { revision: number; menu: MenuTree; pages: MenuLink[] }

// Bilingual starting content for the editor. Account and checkout actions stay in the shop shell.
const header = [
  { ar: 'كل المنتجات', en: 'All products', url: '/products' },
  { ar: 'مقارنة الأدهان', en: 'Compare oils', url: '/#compare' },
  { ar: 'المفضلة', en: 'Favourites', url: '/products?saved=1' },
  { ar: 'الرئيسية', en: 'Home', url: '/' },
  { ar: 'الخدمات', en: 'Services', url: '/services' },
  { ar: 'تواصل معنا', en: 'Contact Us', url: '/contact' },
  { ar: 'حاسبة العطور', en: 'Perfume calculator', url: '/calculator' },
]
const support = [
  { ar: 'المدونة', en: 'Blog', url: '/blog' },
  { ar: 'طلب اتفاقية عدم إفصاح', en: 'NDA Request', url: '/nda-request' },
  { ar: 'الشكاوى', en: 'Complaints', url: '/complaints' },
  { ar: 'الشروط والأحكام', en: 'Terms & Conditions', url: '/terms' },
  { ar: 'سياسة الخصوصية', en: 'Privacy policy', url: '/terms#privacy' },
]
const library = { ar: 'مكتبة العطور', en: 'Perfume library', url: '/library' }
// The starting menu leaves the library out, because it has no books until staff add some.
export const storePages = [...header, ...support, library]
/** Pages that the menu can link to once staff publish them. /terms always exists. */
export const policyPages = policySlugs.filter(slug => slug !== 'terms').map(slug => ({ ...policyTitles[slug], url: `/${slug}` }))
export const categoryPath = /^\/products\?category_slug=[a-zA-Z\d%+*_.-]+$/

// The product endpoint also looks up IDs, so numeric slugs can open another product.
export function matchMenuPage(url: string) {
  const match = /^\/(products|blog)\/([\p{L}\p{N}_-]+)$/u.exec(url)
  if (match?.[1] === 'products' && (!Number.isNaN(Number(match[2])) || match[2].toLowerCase() === 'featured')) return null
  return match
}

export function defaultMenu(departments: MenuLink[]): MenuTree {
  const [all, compare, favourites, , services, contact, calculator] = header
  const oils = departments.filter(item => item.url.endsWith('-oils'))
  const others = departments.filter(item => !oils.includes(item))
  return {
    header: [{ ar: 'أقسام البحر', en: 'Departments', items: header }],
    mega: [
      { ar: 'الأدهان العطرية', en: 'Perfume oils', items: oils },
      { ar: 'العطور والبخور', en: 'Perfumes & incense', items: others },
    ].filter(group => group.items.length),
    footer: [
      { ar: 'المتجر', en: 'Shop', items: [...departments, all, favourites, compare] },
      { ar: 'الدعم', en: 'Support', items: [contact, services, calculator, ...support] },
    ],
  }
}
