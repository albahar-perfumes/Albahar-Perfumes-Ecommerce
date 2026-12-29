import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'

const server = createRequire(new URL('../server/package.json', import.meta.url))
const express = server('express')
const sharp = server('sharp')
const app = express()

const categories = [
  ['perfumes', 'Perfumes', 'العطور'], ['oud-oils', 'Oud Oils', 'دهن العود'], ['incense', 'Incense', 'عود البخور'],
  ['musk-oils', 'Musk Oils', 'دهن المسك'], ['flower-oils', 'Flower Oils', 'دهن الورد'],
].map(([slug, name_en, name_ar], i) => ({ id: i + 1, slug, name_en, name_ar }))

// The homepage needs oils from three departments, the Discovery Set and its full bottles. Names keep the length of the real ones.
const products = [
  ['MUSK-SAFFRON', 4, 12, '12ml', 'bo-rai-oud.webp', 'Saffron Musk Oil Kuwait | Long-Lasting Arabic Perfume - Albahar Perfumes', 'زيت مسك الزعفران في الكويت | عطر عربي ثابت طويل الأمد – البحر للعطور'],
  ['OUD-PRACHIN', 2, 25, '3ml', 'burmi-oud.webp', 'Prachin Thai Oud Oil in Kuwait - Long-lasting Luxury Oud Oil | Al Bahar Perfumes', 'زيت براشين تاي عود في الكويت – زيت عود فاخر طويل الثبات | البحر للعطور'],
  ['MUSK-POMEGRANATE', 4, 10, '12ml', 'fruity-musk.webp', 'Pomegranate Musk Oil Kuwait - Clean Fragrance by Albahar Perfumes', 'زيت مسك الرمان في الكويت – عطر نقي من البحر للعطور'],
  ['PERF-SIGNATURE', 1, 105, '50ml', 'signature-perfume-1.jpg', 'Signature Perfume Kuwait | Long Lasting Unisex Fragrance | Albahar Perfumes', 'عطر سيجنتشر من البحر للعطور – عطر فاخر للجنسين يدوم طويلاً | الكويت'],
  ['ROSE-ISTANBUL', 5, 30, '3ml', 'istanbul-rose.webp', 'Istanbul Rose Oil Kuwait - Fresh Floral by Albahar Perfumes', 'عطر ورد إسطنبول في الكويت – عطر زهري فاخر يدوم طويلاً | البحر للعطور'],
  ['OUD-CHANTHABURI', 2, 20, '3ml', 'chanthaburi-oud.webp', 'Chanthaburi Oud Oil Kuwait - Premium Natural Agarwood Oil | Albahar Perfumes', 'زيت عود شانتابوري في الكويت – زيت عود طبيعي فاخر | البحر للعطور'],
  ['PERF-DISCOVERY', 1, 25, 'set', 'discovery-set-1.jpg', 'Buy Albahar Perfumes Discovery Set Kuwait - Luxury Mini Perfume Set', 'مجموعة ديسكفري من البحر للعطور – مجموعة عطور فاخرة مصغرة | الكويت'],
  ['PERF-MYSTERY', 1, 78, '50ml', 'mystery-perfume-1.jpg', 'Buy Mystery Perfume Kuwait - Albahar Perfumes', 'عطر مايستري في الكويت – عطر فاخر للرجال والنساء | البحر للعطور'],
  ['PERF-JOY', 1, 35, '50ml', 'joy-perfume-1.jpg', 'Buy Joy Perfume Kuwait by AlBahar Perfumes - Best Long Lasting Luxury Unisex Oud Fragrance', 'عطر جوي من البحر للعطور – عطر فاخر للجنسين يدوم طويلاً | الكويت'],
  ['PERF-HERITAGE', 1, 41, '50ml', 'heritage-perfume-1.jpg', 'Buy Heritage Perfume Kuwait by Albahar Perfumes - Best Luxury Long Lasting Oud Fragrance', 'عطر هيريتج من البحر للعطور – أفضل عطر عود فاخر يدوم طويلاً | الكويت'],
].map(([sku, category_id, price, volume, image, name_en, name_ar], i) => ({
  id: i + 1, slug: `sample-${i + 1}`, sku, category_id, name_en, name_ar, price, volume, in_stock: true, has_variants: false,
  description_en: 'A blend of amber, rose and oud oil, made for daily wear and for gifts to family and friends.',
  description_ar: 'مزيج من العنبر والورد ودهن العود، مناسب للاستخدام اليومي ولهدايا العائلة والأصدقاء في كل المناسبات.',
  images: JSON.stringify([`product-${image}`]),
}))
export const product = products[0]
export const productPath = `/products/${product.slug}`
/** How long each kind of reply takes, in ms. */
export const delays = { api: 300, font: 150, photo: 0 }
/** Replies that also wait for a promise, by API path. */
export const held = new Map()
const fixtures = {
  '/homepage': null,
  '/menu': null,
  '/settings': { deliveryFee: 3, cashOrderLimit: 100, deliveryEstimate: { en: 'Within 24 hours', ar: 'خلال ٢٤ ساعة' }, announcement: { enabled: false } },
  '/categories': categories,
  '/products': products,
  '/products/featured': products.slice(0, 4),
  [productPath]: product,
  [`${productPath}/variants`]: [],
  '/products/cart': { lines: [{ price: product.price, list_price: null }] },
  '/instagram/posts': [],
}

app.use((_req, res, next) => {
  res.set('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:")
  next()
})
app.use(server('compression')())
// This same-origin neutral page keeps the first application load cold in Lighthouse.
app.get('/lab-blank.html', (_req, res) => res.type('html').send('<!doctype html><link rel="icon" href="data:,">'))
app.use('/api', async (req, res) => {
  if (!Object.hasOwn(fixtures, req.path)) return res.status(404).json({ ok: false, error: 'Missing mobile lab fixture' })
  let data = fixtures[req.path]
  if (req.path === '/products') {
    const { sku, category, category_slug } = req.query
    const wanted = category_slug ? categories.find(c => c.slug === category_slug)?.id : Number(category)
    data = products.filter(p => (!sku || sku === p.sku) && (!wanted || wanted === p.category_id))
  }
  if (req.path === productPath && req.query.full) data = { ...product,
    related: products.filter(p => p.category_id === product.category_id && p !== product).slice(0, 4),
    reviews: [{ id: 1, rating: 5, name: { ar: 'سارة م.', en: 'Sara M.' }, created_at: '2026-01-01' }] }
  // Let the loading state paint, even on loopback.
  await Promise.all([delay(delays.api), held.get(req.path)])
  res.json({ ok: true, data, total: Array.isArray(data) ? data.length : undefined })
})
app.use(['/fonts', '/g1/fonts'], async (_req, _res, next) => { await delay(delays.font); next() })
app.use(['/imgs', /^\/g1\/[\w-]+\.webp$/], async (_req, _res, next) => { await delay(delays.photo); next() })
app.get('/imgs/:name.webp', async (req, res) => {
  if (!/^[\w-]+$/.test(req.params.name)) return res.sendStatus(404)
  const file = ['webp', 'jpg', 'png'].map(ext => resolve('data/imgs', `${req.params.name}.${ext}`)).find(existsSync)
  if (!file) return res.sendStatus(404)
  const width = Number(req.query.w)
  const image = sharp(file)
  const meta = await image.metadata()
  if (meta.format === 'webp' && (!width || meta.width <= width)) return res.type('webp').send(await readFile(file))
  if (width > 0 && width <= 4096) image.resize({ width, withoutEnlargement: true })
  res.type('webp').send(await image.webp({ quality: 80 }).toBuffer())
})
const dist = resolve('client/dist/mobile-lab')
app.use(express.static(dist))
app.get(['/products', productPath, '/cart', '/checkout'], (_req, res) => res.sendFile('index.html', { root: dist }))

export function listen(port) {
  return app.listen(port, '127.0.0.1')
}
