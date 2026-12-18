import { displayPrices } from '../lib/pricing'

export function Price({ item, quantity }: { item: { price: number | null; list_price?: number | null }; quantity?: number }) {
  if (item.price === null) return null
  const { original, current } = displayPrices({ price: item.price, list_price: item.list_price }, quantity)
  return <span className="inline-flex flex-wrap items-baseline gap-x-2">
    {original && <del dir="ltr" className="text-ink-muted font-normal text-sm">{original}</del>}
    <bdi dir="ltr">{current}</bdi>
  </span>
}
