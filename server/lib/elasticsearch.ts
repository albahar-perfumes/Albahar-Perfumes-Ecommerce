import { Client } from '@elastic/elasticsearch'

const ES_URL = process.env.ELASTICSEARCH_URL || ''

let client: Client | null = null

export function getEsClient(): Client | null {
  if (client) return client
  if (!ES_URL) return null
  try {
    client = new Client({ node: ES_URL, requestTimeout: 5000 })
  } catch {
    console.warn('Elasticsearch client creation failed — search will be disabled')
  }
  return client
}

const INDEX = 'products'

// One short attempt while a shopper waits. Indexing keeps the client's longer timeout and its retries.
const SEARCH = { requestTimeout: 800, maxRetries: 0 }

// SQL answers every search while this is false. One syncIndex() is then running or due.
let ready = false

/** Builds the index from the catalogue, then lets searches use it. Tries again every 30 s until it works. */
export async function syncIndex(): Promise<void> {
  const c = getEsClient()
  if (!c) return
  try {
    await createIndex(c)
    await bulkIndexAll(c)
    ready = true
  } catch (err) {
    console.warn('Elasticsearch: index sync failed, SQL answers searches:', (err as Error).message)
    syncLater()
  }
}

function syncLater() {
  ready = false
  setTimeout(() => void syncIndex(), 30_000).unref()
}

function failed(action: string, err: unknown) {
  console.warn(`Elasticsearch: ${action} failed:`, (err as Error).message)
  // Elasticsearch works but refused this one request, such as a search with too many words.
  if ((err as { statusCode?: number }).statusCode === 400) return
  if (ready) syncLater()
}

async function createIndex(c: Client): Promise<void> {
  const exists = await c.indices.exists({ index: INDEX })
  if (!exists) {
    await c.indices.create({
      index: INDEX,
      settings: {
        analysis: {
          analyzer: {
            arabic_analyzer: {
              type: 'arabic',
            },
          },
        },
      },
      mappings: {
        properties: {
          id: { type: 'integer' },
          name_ar: { type: 'text', analyzer: 'arabic_analyzer', fields: { raw: { type: 'keyword' } } },
          name_en: { type: 'text', fields: { raw: { type: 'keyword' } } },
          description_ar: { type: 'text', analyzer: 'arabic_analyzer' },
          description_en: { type: 'text' },
          tags: { type: 'text' },
          category_id: { type: 'integer' },
          price: { type: 'float' },
          featured: { type: 'boolean' },
          sku: { type: 'keyword' },
          slug: { type: 'keyword' },
        },
      },
    })
    console.info('Elasticsearch: products index created')
  }
}

export function indexProduct(product: Record<string, unknown>): void {
  const c = getEsClient()
  if (!c) return
  const id = String(product.id)
  const body: Record<string, unknown> = {
    id: product.id,
    name_ar: product.name_ar,
    name_en: product.name_en,
    description_ar: product.description_ar,
    description_en: product.description_en,
    tags: product.tags,
    category_id: product.category_id,
    price: product.price,
    featured: product.featured ? true : false,
    sku: product.sku,
    slug: product.slug,
    images: product.images,
  }
  // Indexing into a missing index would create it without the Arabic analyzer.
  void c.indices.exists({ index: INDEX }).then((exists) => {
    if (!exists) throw new Error('the index is missing')
    return c.index({ index: INDEX, id, body })
  }).catch((err) => failed('index doc', err))
}

export function unindexProduct(productId: number): void {
  const c = getEsClient()
  if (!c) return
  void c.delete({ index: INDEX, id: String(productId) }).catch((err) => {
    if ((err as { statusCode?: number }).statusCode !== 404) {
      console.warn('Elasticsearch: delete doc failed:', (err as Error).message)
    }
  })
}

async function bulkIndexAll(c: Client): Promise<void> {
  const { getDb } = await import('../db/index.js')
  const db = getDb()
  const products = db.prepare('SELECT * FROM products').all() as Record<string, unknown>[]
  if (products.length === 0) return

  const body = products.flatMap((p) => [
    { index: { _index: INDEX, _id: String(p.id) } },
    {
      id: p.id,
      name_ar: p.name_ar,
      name_en: p.name_en,
      description_ar: p.description_ar,
      description_en: p.description_en,
      tags: p.tags,
      category_id: p.category_id,
      price: p.price,
      featured: p.featured ? true : false,
      sku: p.sku,
      slug: p.slug,
      images: p.images,
    },
  ])

  const response = await c.bulk({ refresh: true, body })
  if (response.errors) {
    console.warn('Elasticsearch: bulk index had errors:', response.errors)
  } else {
    console.info(`Elasticsearch: bulk-indexed ${products.length} products`)
  }
}

export async function searchProducts(q: string): Promise<number[] | null> {
  const c = getEsClient()
  if (!c || !ready) return null
  try {
    const result = await c.search<{ id: number }>({
      index: INDEX,
      _source: ['id'],
      size: 1000,
      query: {
        multi_match: {
          query: q,
          fields: ['name_ar', 'name_en', 'description_ar', 'description_en', 'tags^2'],
          type: 'best_fields',
        },
      },
    }, SEARCH)
    return result.hits.hits.map((h) => h._source!.id)
  } catch (err) {
    failed('search', err)
    return null
  }
}

export async function suggestProducts(q: string): Promise<Array<{ name_ar: string; name_en: string; slug: string; price: number; image: string | null }> | null> {
  const c = getEsClient()
  if (!c || !ready) return null
  try {
    const result = await c.search<{ name_ar: string; name_en: string; slug: string; price: number; images: string }>({
      index: INDEX,
      _source: ['name_ar', 'name_en', 'slug', 'price', 'images'],
      size: 8,
      query: {
        multi_match: {
          query: q,
          fields: ['name_ar', 'name_en'],
          type: 'phrase_prefix',
        },
      },
    }, SEARCH)
    return result.hits.hits.map((h) => {
      const s = h._source!
      let image: string | null = null
      if (s.images) {
        try { const arr = JSON.parse(s.images) as string[]; if (arr.length > 0) image = arr[0] } catch {}
      }
      return { name_ar: s.name_ar, name_en: s.name_en, slug: s.slug, price: s.price, image }
    })
  } catch (err) {
    failed('suggest', err)
    return null
  }
}
