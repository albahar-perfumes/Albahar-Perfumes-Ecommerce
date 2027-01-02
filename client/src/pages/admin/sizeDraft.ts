import type { Product } from '../../lib/types'

const FIELDS = ['price', 'wholesale_price', 'stock'] as const
type Field = typeof FIELDS[number]
type Changes = { price?: number | null; wholesale_price?: number | null; stock?: number }
/** A product without sizes is edited as one size with the ID 0. */
export type Size = { id: number; sku?: string; name_ar?: string; name_en?: string; price: number | null; wholesale_price?: number | null; stock: number }
/** An entry that needs review because the original value changed or its size disappeared. */
type Lost = { size: Size; field: Field; value: string }
/**
 * The product as staff opened it, and the text they typed over it for each size.
 * The problem from a failed save stays here too, so closing the form cannot hide it.
 */
export type SizeDraft = { product: Product; values: Record<number, Partial<Record<Field, string>>>; problem?: { stale: boolean; targetChanged?: number | 'all'; lost: Lost[] } }

export function stockTarget({ sku, name_ar, name_en, volume }: Product, size?: Size) {
  return size?.id ? { sku, name_ar, name_en, size_en: size.name_en!, size_ar: size.name_ar! }
    : { sku, name_ar, name_en, volume: volume ?? null }
}

export function priceTarget(product: Product, size: Size, changes: Changes) {
  if (changes.price === undefined && changes.wholesale_price === undefined) return
  return { ...stockTarget(product, size), ...changes.price !== undefined && { price: size.price },
    ...changes.wholesale_price !== undefined && { wholesale_price: size.wholesale_price ?? null } }
}

export function sameProduct(a: Product, b: Product) {
  return a.sku === b.sku && a.name_en === b.name_en && a.name_ar === b.name_ar
}

export function changedTarget(draft: SizeDraft, id: number | 'all' = 'all'): SizeDraft {
  return { ...draft, problem: { stale: true, targetChanged: id, lost: draft.problem?.lost ?? [] } }
}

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
  if (problem?.targetChanged !== undefined) return { ...problem, lost }
  return lost.length ? { stale: true, lost } : undefined
}

/** Once a size is saved, retrying a later size must not send it again. */
export function savedSize({ product, values, problem }: SizeDraft, size: Size, changes: Changes): SizeDraft {
  const next = { ...product, ...size.id ? { sizes: product.sizes?.map(old => old.id === size.id ? { ...old, ...changes } : old) } : changes } as Product
  return { product: next, values: Object.fromEntries(Object.entries(values).filter(([id]) => Number(id) !== size.id)),
    problem: keepLost(problem, lost => lost.size.id === size.id && lost.field in changes) }
}

/** Reapply drafts only to the same bottle and unchanged fields. Show other entries beside the current values. */
export function withNewStock(draft: SizeDraft, product: Product): SizeDraft {
  if (draft.problem?.targetChanged === 'all') return draft
  const now = new Map(sizesOf(product).map(size => [size.id, size]))
  const values: SizeDraft['values'] = {}, lost: Lost[] = []
  for (const size of sizesOf(draft.product)) {
    const next = now.get(size.id)
    for (const field of Object.keys(changesOf(size, draft)) as Field[]) {
      const value = draft.values[size.id][field]!
      if (next && (!sameProduct(draft.product, product) || (size.id
        ? next.name_en !== size.name_en || next.name_ar !== size.name_ar : draft.product.volume !== product.volume))) return changedTarget(draft, size.id)
      if (next && next[field] === size[field]) values[size.id] = { ...values[size.id], [field]: value }
      else lost.push({ size, field, value })
    }
  }
  const earlier = keepLost(draft.problem, old => lost.some(({ size, field }) => size.id === old.size.id && field === old.field))
  return { product, values, problem: { stale: true, lost: [...earlier?.lost ?? [], ...lost] } }
}
