import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'

const server = createRequire(new URL('../server/package.json', import.meta.url))
const express = server('express')
const sharp = server('sharp')
const app = express()

const products = ['bo-rai-oud', 'burmi-oud', 'chanthaburi-oud', 'chiang-mai-oud', 'culture-perfume', 'fruity-musk'].map((image, i) => ({
  id: i + 1, slug: `sample-${i + 1}`, sku: i === 0 ? 'MUSK-SAFFRON' : `LAB-${i + 1}`, category_id: 1,
  name_en: `Amber Oud ${i + 1}`, name_ar: `دهن عود العنبر ${i + 1}`,
  description_en: 'A blend of amber, rose and oud oil.', description_ar: 'مزيج من العنبر والورد ودهن العود.',
  price: 12, in_stock: true, has_variants: false, volume: '12ml', images: JSON.stringify([`product-${image}.webp`]),
}))
export const product = products[0]
export const productPath = `/products/${product.slug}`
const fixtures = {
  '/homepage': null,
  '/settings': { deliveryFee: 3, cashOrderLimit: 100, deliveryEstimate: { en: 'Within 24 hours', ar: 'خلال ٢٤ ساعة' }, announcement: { enabled: false } },
  '/categories': [{ id: 1, slug: 'perfumes', name_en: 'Perfumes', name_ar: 'العطور' }],
  '/products': products,
  '/products/featured': products,
  [productPath]: product,
  [`${productPath}/variants`]: [],
  '/products/cart': { lines: [{ price: product.price, list_price: null }] },
  '/reviews': [{ id: 1, rating: 5, user_name_ar: 'زائر', user_name_en: 'Guest', created_at: '2026-01-01' }],
  '/instagram/posts': [{ id: 1, permalink: '#', thumbnail_url: '/imgs/product-fruity-musk.webp' }],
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
    const { sku, category_slug } = req.query
    data = products.filter(p => (!sku || sku === p.sku) && (!category_slug || category_slug === 'perfumes'))
  }
  // Let the loading state paint, even on loopback.
  await delay(300)
  res.json({ ok: true, data, total: Array.isArray(data) ? data.length : undefined })
})
app.use(['/fonts', '/g1/fonts'], async (_req, _res, next) => { await delay(150); next() })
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
