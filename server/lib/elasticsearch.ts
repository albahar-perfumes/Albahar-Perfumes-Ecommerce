import { Client, type estypes } from '@elastic/elasticsearch'
import { getDb } from '../db/index.js'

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

// The most both steps of a search may take, so that SQL can start within 800 ms. Indexing keeps the client's longer timeout and its retries.
const SEARCH_MS = 750

// SQL answers every search while this is false. One syncIndex() is then running or due.
let ready = false

// Changes to the index wait for each other, so an older copy of a product never replaces a newer one.
let changes = Promise.resolve()

/** Builds the index from the catalogue, then lets searches use it. Tries again every 30 s until it works. */
export function syncIndex(): Promise<void> {
  const c = getEsClient()
  if (!c) return Promise.resolve()
  changes = changes.then(async () => {
    await createIndex(c)
    await bulkIndexAll(c)
    ready = true
  }).catch(err => {
    console.warn('Elasticsearch: index sync failed, SQL answers searches:', (err as Error).message)
    syncLater()
  })
  return changes
}

function syncLater() {
  ready = false
  setTimeout(() => void syncIndex(), 30_000).unref()
}

async function createIndex(c: Client): Promise<void> {
  const notes = {
    notes_ar: { type: 'text', analyzer: 'arabic_analyzer' },
    notes_en: { type: 'text' },
  } as const
  const exists = await c.indices.exists({ index: INDEX })
  if (exists) {
    await c.indices.putMapping({ index: INDEX, properties: notes })
  } else {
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
          ...notes,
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

export function notesSql(lang: 'ar' | 'en') {
  return `concat_ws(' ', json_extract(products.details, '$.top.${lang}'),
    json_extract(products.details, '$.heart.${lang}'), json_extract(products.details, '$.base.${lang}'))`
}

type IndexedProduct = { id: number; featured: number } & Record<string, string | number | null>
const indexedFields = `id, name_ar, name_en, description_ar, description_en, tags, category_id, price, featured, sku, slug, images,
  ${notesSql('ar')} AS notes_ar, ${notesSql('en')} AS notes_en`
const indexed = (product: IndexedProduct) => ({ ...product, featured: product.featured === 1 })

/** Copies the saved product to the index, or removes one that staff deleted. */
export function indexProduct(id: number): void {
  const c = getEsClient()
  if (!c) return
  changes = changes.then(async () => {
    // The next sync reads the whole catalogue.
    if (!ready) return
    // Indexing into a missing index would create it without the Arabic analyzer.
    if (!await c.indices.exists({ index: INDEX })) throw new Error('the index is missing')
    const product = getDb().prepare<[number], IndexedProduct>(`SELECT ${indexedFields} FROM products WHERE id = ?`).get(id)
    if (product) await c.index({ index: INDEX, id: String(id), document: indexed(product) })
    else await c.delete({ index: INDEX, id: String(id) }, { ignore: [404] })
  }).catch(err => {
    console.warn('Elasticsearch: product update failed:', (err as Error).message)
    if (ready) syncLater()
  })
}

/** Runs a search. A missing part of the answer counts as a failure. */
async function complete(search: Promise<estypes.SearchResponse>) {
  const result = await search
  if (result.timed_out || result._shards.failed) throw new Error('the answer is incomplete')
  return result.hits.hits
}

async function bulkIndexAll(c: Client): Promise<void> {
  const old = await complete(c.search({ index: INDEX, _source: false, size: 10_000 }))
  const products = getDb().prepare<[], IndexedProduct>(`SELECT ${indexedFields} FROM products`).all()
  const ids = new Set(products.map(p => String(p.id)))
  const operations = [
    ...old.filter(h => !ids.has(h._id!)).map(h => ({ delete: { _index: INDEX, _id: h._id } })),
    ...products.flatMap(p => [{ index: { _index: INDEX, _id: String(p.id) } }, indexed(p)]),
  ]
  if (!operations.length) return
  const { errors } = await c.bulk({ refresh: true, operations })
  if (errors) throw new Error('some products were refused')
  console.info(`Elasticsearch: bulk-indexed ${products.length} products`)
}

/** Every word must match, whole or from its first letters. A loose match also accepts typos, and phrases may miss words. */
function wordsMatch(term: string, loose: boolean): estypes.QueryDslQueryContainer {
  // The Arabic analyzer keeps "ال" on a word that a shopper has only started to type.
  const words = term.split(' ').map(word => word.replace(/^ال/, '')).filter(word => word.length > 1)
  const fields = ['name_ar', 'name_en', 'description_ar', 'description_en', 'notes_ar', 'notes_en', 'tags^2']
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

/** IDs of the matching products, best first. Null means that SQL must answer.
 * `typed` still has the dots and slashes that a SKU can contain. */
export async function searchProducts(q: string, typed: string): Promise<number[] | null> {
  const c = getEsClient()
  if (!c || !ready) return null
  // The search fields accept 120 characters. A longer request must not use up the time limit.
  const term = q.slice(0, 120).trim()
  const options = { signal: AbortSignal.timeout(SEARCH_MS), maxRetries: 0 }
  const find = async (query: estypes.QueryDslQueryContainer) => {
    // Equal scores need a fixed order, or a product can repeat on the next page.
    const hits = await complete(c.search({ index: INDEX, _source: false, size: 1000, sort: ['_score', { id: 'desc' }], query }, options))
    return hits.map(h => Number(h._id))
  }
  try {
    const code = typed.trim().slice(0, 120)
    // "FO HED 129" also finds FO-HED-129.
    const skus = [...new Set([code, code.replace(/\s+/g, '-')])].map(value => ({ prefix: { sku: { value, case_insensitive: true, boost: 20 } } }))
    const ids = await find({ bool: { should: [wordsMatch(term, false), ...skus] } })
    return ids.length ? ids : await find(wordsMatch(term, true))
  } catch (err) {
    console.warn('Elasticsearch: search failed:', (err as Error).message)
    // With status 400 it works but refused this one search, such as one with too many words.
    if (ready && (err as { statusCode?: number }).statusCode !== 400) syncLater()
    return null
  }
}
