import type { Product } from '../../lib/types'

const FIELDS = ['price', 'wholesale_price', 'stock'] as const
type Field = typeof FIELDS[number]
type Changes = { price?: number | null; wholesale_price?: number | null; stock?: number }
/** A product without sizes is edited as one size with the ID 0. */
export type Size = { id: number; sku?: string; name_ar?: string; name_en?: string; price: number | null; wholesale_price?: number | null; stock: number }
/** A typed value that no longer has a field, because its size is gone or its stock changed. */
type Lost = { size: Size; field: Field; value: string }
/**
 * The product as staff opened it, and the text they typed over it for each size.
 * The problem from a failed save stays here too, so closing the form cannot hide it.
 */
export type SizeDraft = { product: Product; values: Record<number, Partial<Record<Field, string>>>; problem?: { stale: boolean; lost: Lost[] } }

export function sizesOf(product: Product): Size[] {
  return product.sizes?.length ? product.sizes : [{ id: 0, price: product.price, wholesale_price: product.wholesale_price, stock: product.stock }]
}

export function changesOf(size: Size, { values }: SizeDraft): Changes {
  return Object.fromEntries(FIELDS.flatMap(field => {
    const text = values[size.id]?.[field]
    if (text === undefined) return []
    const next = text.trim() === '' ? null : Number(text)
    return next === (size[field] ?? null) ? [] : [[field, next]]
  }))
}

export function changeCount(draft: SizeDraft) {
  return sizesOf(draft.product).reduce((count, size) => count + Object.keys(changesOf(size, draft)).length, 0)
}

export function isUnsaved(draft: SizeDraft) {
  return changeCount(draft) > 0 || !!draft.problem?.lost.length
}

export function typeInto(draft: SizeDraft, id: number, field: Field, text: string): SizeDraft {
  return { ...draft, values: { ...draft.values, [id]: { ...draft.values[id], [field]: text } } }
}

/** Values that an earlier save could not use stay until staff save that field again or choose Undo. */
export function keepLost(problem: SizeDraft['problem'], settled: (lost: Lost) => boolean = () => false): SizeDraft['problem'] {
  const lost = problem?.lost.filter(value => !settled(value)) ?? []
  return lost.length ? { stale: true, lost } : undefined
}

/** Once a size is saved, retrying a later size must not send it again. */
export function savedSize({ product, values, problem }: SizeDraft, size: Size, changes: Changes): SizeDraft {
  const next = { ...product, ...size.id ? { sizes: product.sizes?.map(old => old.id === size.id ? { ...old, ...changes } : old) } : changes } as Product
  return { product: next, values: Object.fromEntries(Object.entries(values).filter(([id]) => Number(id) !== size.id)),
    problem: keepLost(problem, lost => lost.size.id === size.id && lost.field in changes) }
}

/** Shows the new quantities. Typed prices stay, and so do typed quantities for sizes whose stock did not change. */
export function withNewStock(draft: SizeDraft, product: Product): SizeDraft {
  const now = new Map(sizesOf(product).map(size => [size.id, size.stock]))
  const values: SizeDraft['values'] = {}, lost: Lost[] = []
  for (const size of sizesOf(draft.product)) for (const field of Object.keys(changesOf(size, draft)) as Field[]) {
    const value = draft.values[size.id][field]!
    if (now.has(size.id) && (field !== 'stock' || now.get(size.id) === size.stock)) values[size.id] = { ...values[size.id], [field]: value }
    else lost.push({ size, field, value })
  }
  const earlier = keepLost(draft.problem, old => lost.some(({ size, field }) => size.id === old.size.id && field === old.field))
  return { product, values, problem: { stale: true, lost: [...earlier?.lost ?? [], ...lost] } }
}
