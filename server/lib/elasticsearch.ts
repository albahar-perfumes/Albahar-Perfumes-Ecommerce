import { Client, type estypes } from '@elastic/elasticsearch'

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

// The most a shopper waits for both steps of a search. Indexing keeps the client's longer timeout and its retries.
const SEARCH_MS = 800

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
    if ((err as { statusCode?: number }).statusCode !== 404) failed('delete doc', err)
  })
}

async function bulkIndexAll(c: Client): Promise<void> {
  const { getDb } = await import('../db/index.js')
  // Read the index before the catalogue, so a product added meanwhile is not taken for a deleted one.
  const indexed = await c.search({ index: INDEX, _source: false, size: 10_000 })
  const db = getDb()
  const products = db.prepare('SELECT * FROM products').all() as Record<string, unknown>[]
  const ids = new Set(products.map(p => String(p.id)))
  const deleted = indexed.hits.hits.filter(h => !ids.has(h._id!)).map(h => ({ delete: { _index: INDEX, _id: h._id } }))
  const body = [...deleted, ...products.flatMap((p) => [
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
  ])]
  if (!body.length) return

  const response = await c.bulk({ refresh: true, body })
  if (response.errors) {
    console.warn('Elasticsearch: bulk index had errors:', response.errors)
  } else {
    console.info(`Elasticsearch: bulk-indexed ${products.length} products`)
  }
}

/** Every word must match, whole or from its first letters. A loose match also accepts typos, and phrases may miss words. */
function wordsMatch(term: string, loose: boolean): estypes.QueryDslQueryContainer {
  // The Arabic analyzer keeps "ال" on a word that a shopper has only started to type.
  const words = term.split(' ').map(word => word.replace(/^ال/, '')).filter(word => word.length > 1)
  const fields = ['name_ar', 'name_en', 'description_ar', 'description_en', 'tags^2']
  return { bool: {
    minimum_should_match: loose ? '1<60%' : '100%',
    should: (words.length ? words : [term]).map(query => ({ bool: { should: [
      // With one fixed letter "mask" finds "musk". With two, Arabic searches such as "ورود" lose their products.
      { multi_match: { query, fields, ...(loose && { fuzziness: 'AUTO', prefix_length: /^[a-z]/i.test(query) ? 2 : 1 }) } },
      // "oils" also finds "oil".
      { multi_match: { query: query.replace(/(?<=[a-z]{3})s$/i, ''), fields, type: 'bool_prefix' } },
    ] } })),
  } }
}

/** IDs of the matching products, best first. Null means that SQL must answer. */
export async function searchProducts(q: string): Promise<number[] | null> {
  const c = getEsClient()
  if (!c || !ready) return null
  // The search fields accept 120 characters. A longer request must not use up the time limit.
  const term = q.slice(0, 120).trim()
  const options = { signal: AbortSignal.timeout(SEARCH_MS), maxRetries: 0 }
  const find = async (query: estypes.QueryDslQueryContainer) => {
    // Equal scores need a fixed order, or a product can repeat on the next page.
    const result = await c.search({ index: INDEX, _source: false, size: 1000, sort: ['_score', { id: 'desc' }], query }, options)
    return result.hits.hits.map(h => Number(h._id))
  }
  try {
    const sku = { prefix: { sku: { value: term.replaceAll(' ', '-'), case_insensitive: true, boost: 20 } } }
    const ids = await find({ bool: { should: [wordsMatch(term, false), sku] } })
    return ids.length ? ids : await find(wordsMatch(term, true))
  } catch (err) {
    failed('search', err)
    return null
  }
}
