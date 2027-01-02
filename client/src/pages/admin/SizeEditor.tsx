import { useEffect, useId, useRef, type ReactNode, type SubmitEvent } from 'react'
import { useLingui } from '@lingui/react'
import { getAdminProduct, updateAdminProduct, updateAdminVariant } from '../../lib/api'
import { getTokenFromStorage, HttpError } from '../../lib/api/core'
import { can } from '../../lib/types'
import { useAuth } from '../../contexts/AuthContext'
import { useLocale } from '../../contexts/LocaleContext'
import { useProductWrites } from '../../contexts/ProductWrites'
import { Input } from '../../components/Input'
import { AdminIcon } from './AdminIcon'
import { focusIfLost, watchFocus } from './focusOnMount'
import { Money } from './Money'
import { changeCount, changedTarget, changesOf, keepLost, priceTarget, savedSize, sizesOf, stockTarget, typeInto, withNewStock, type Size, type SizeDraft } from './sizeDraft'

/** Why the last save failed, with any typed values that no longer have a field. */
export function SizeProblem({ problem }: Pick<SizeDraft, 'problem'>) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  if (!problem) return null
  const labels = { price: i18n.t('Price'), wholesale_price: i18n.t('Wholesale'), stock: i18n.t('Stock') }
  return <div role="alert" tabIndex={-1} ref={focusIfLost} className="py-2 text-destructive outline-none">
    {problem.targetChanged !== undefined ? <p>{i18n.t('The product or size changed. Copy your changes, then reload the page and check the product and size.')}</p>
      : !problem.stale ? <p>{i18n.t('Could not save. Check the details and try again.')}</p>
      : <>{(!problem.lost.length || problem.lost.some(entry => entry.field === 'stock')) && <p>{i18n.t('The stock changed while you were editing. Check the new quantities, then make your change again.')}</p>}
        {problem.lost.some(entry => entry.field !== 'stock') && <p>{i18n.t('Prices changed. Review sizes and prices before saving.')}</p>}</>}
    {problem.lost.length > 0 && <><p className="mt-1">{i18n.t('You entered:')}</p>
      <ul>{problem.lost.map(({ size, field, value }) => <li key={`${size.id}${field}`}>
        {size.id > 0 && <><bdi>{locale === 'ar' ? size.name_ar : size.name_en}</bdi>, </>}{labels[field]}: <bdi>{value || i18n.t('Default')}</bdi></li>)}</ul></>}
  </div>
}

export function SizePriceHint({ id }: { id: string }) {
  const { i18n } = useLingui()
  return <p id={id} className="text-sm text-ink-muted">{i18n.t("Leave a size price blank to use the product's current price. Sales that include this size still apply.")}</p>
}

export function WholesaleHint({ id, sized }: { id: string; sized: boolean }) {
  const { i18n } = useLingui()
  return <p id={id} className="text-sm text-ink-muted">{sized
    ? i18n.t("Leave Wholesale blank to use the product's wholesale price. If none is set, the size's current retail price applies, including any sale.")
    : i18n.t('Leave Wholesale blank to use the current retail price, including any sale.')}</p>
}

/** Edits the price and stock of every size. The caller keeps the draft, so it can outlive this form. */
export function SizeEditor({ draft, onChange, onSettled, onRemove, children }: {
  draft: SizeDraft; onChange: (draft: SizeDraft) => void
  /** A failed save can still have saved some sizes. */
  onSettled: (saved: boolean, moved: boolean) => void; onRemove?: (size: Size) => void; children?: ReactNode
}) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { user } = useAuth()
  const wholesale = can(user, 'edit_wholesale_prices'), catalogue = can(user, 'edit_products_and_stock')
  const writes = useProductWrites()
  const { product, values, problem } = draft
  const priceHint = useId(), wholesaleHint = useId()
  const sized = !!product.sizes?.length
  const saving = writes.pending.has(product.id)
  const closed = useRef(false)
  useEffect(() => {
    closed.current = false
    return () => { closed.current = true }
  }, [])
  const count = changeCount(draft)
  const blocked = problem?.targetChanged
  const idle = !count || saving || blocked === 'all' || (blocked !== undefined && sizesOf(product).some(size =>
    size.id === blocked && Object.keys(changesOf(size, draft)).length))

  async function save(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    if (idle) return
    // Enter saves from any field, but the result appears beside the button.
    e.nativeEvent.submitter?.focus()
    writes.start(product.id, 'variant')
    const moved = watchFocus(), token = getTokenFromStorage()
    let current: SizeDraft = { product, values, problem: keepLost(problem) }
    let savingId = 0
    onChange(current)
    try {
      for (const size of sizesOf(product)) {
        const changes = changesOf(size, draft)
        if (!Object.keys(changes).length) continue
        // Another tab can change the login between two sizes. The rest must not be saved under the new name.
        if (getTokenFromStorage() !== token) throw new Error('Session changed')
        savingId = size.id
        const body = { ...changes, price_target: priceTarget(product, size, changes),
          ...changes.stock !== undefined && { stock_was: size.stock, stock_target: stockTarget(product, size) } }
        if (size.id) await updateAdminVariant(size.id, body)
        else await updateAdminProduct(product.id, { ...body, price: changes.price ?? undefined })
        current = savedSize(current, size, changes)
      }
      onChange(current)
      onSettled(true, moved())
    } catch (e) {
      if (e instanceof HttpError && (e.message === 'STOCK_TARGET_CHANGED' || e.message === 'PRICE_TARGET_CHANGED')) {
        onChange(changedTarget(current, savingId))
      } else {
        // Someone can also add the first size, or delete this one, while it is being edited.
        const stale = e instanceof HttpError && (e.status === 409 || e.status === 404)
        const fresh = stale && await getAdminProduct(product.id).catch(() => undefined)
        onChange(fresh ? withNewStock(current, fresh) : { ...current, problem: { ...current.problem, stale: false, lost: current.problem?.lost ?? [] } })
      }
      onSettled(false, moved())
    } finally {
      writes.finish(product.id, closed.current)
    }
  }

  const amount = (value?: number | null) => value == null ? '' : value.toFixed(3)
  return <form className="pb-2" onSubmit={e => void save(e)}>
    {catalogue && sized && <SizePriceHint id={priceHint} />}
    {wholesale && <WholesaleHint id={wholesaleHint} sized={sized} />}
    {sizesOf(product).map(size => {
      const typed = values[size.id] ?? {}, stock = typed.stock ?? String(size.stock)
      const name = locale === 'ar' ? size.name_ar : size.name_en
      const changed = changesOf(size, draft).stock !== undefined
      const set = (...change: [field: 'price' | 'wholesale_price' | 'stock', text: string]) => { if (!saving) onChange(typeInto(draft, size.id, ...change)) }
      const step = (by: number) => set('stock', String(Math.max(0, (Number(stock) || 0) + by)))
      return <fieldset key={size.id} className="min-w-0 pt-2 pb-2.5">
        {name && <legend className="float-start font-semibold">{name}</legend>}
        <p className="flow-root text-end text-sm">{changed ? <span className="text-ink-muted">{i18n.t('Was {number}', { number: size.stock })}</span>
          : size.stock === 0 && <span className="font-semibold text-destructive">{i18n.t('Out of Stock')}</span>}</p>
        <div className="admin-size clear-both">
          {catalogue ? <label>{i18n.t('Price')}<Input dir="ltr" type="number" inputMode="decimal" min="0" step="0.001" readOnly={saving} required={!size.id}
            aria-describedby={sized ? priceHint : undefined} value={typed.price ?? amount(size.price)} onChange={e => set('price', e.target.value)} /></label>
            : <p>{i18n.t('Price')}<Money amount={size.price ?? product.price} /></p>}
          {wholesale && <label>{i18n.t('Wholesale')}<Input dir="ltr" type="number" inputMode="decimal" min="0" step="0.001" readOnly={saving}
            aria-describedby={wholesaleHint} value={typed.wholesale_price ?? amount(size.wholesale_price)}
            onChange={e => set('wholesale_price', e.target.value)} /></label>}
          {catalogue ? <div><span aria-hidden="true">{i18n.t('Stock')}</span>
            <div className="admin-step" data-changed={changed || undefined}>
              <button type="button" aria-label={i18n.t('Decrease stock')} aria-disabled={saving || Number(stock) <= 0} onClick={() => step(-1)}><AdminIcon name="minus" size={18} /></button>
              <input dir="ltr" type="number" inputMode="numeric" required min="0" step="1" aria-label={i18n.t('Stock')} readOnly={saving} value={stock} onChange={e => set('stock', e.target.value)} />
              <button type="button" aria-label={i18n.t('Increase stock')} aria-disabled={saving} onClick={() => step(1)}><AdminIcon name="plus" size={18} /></button>
            </div></div>
            : <p>{i18n.t('Stock')}<bdi>{size.stock}</bdi></p>}
        </div>
        {onRemove && <button type="button" className="admin-link text-destructive" aria-disabled={saving} onClick={() => { if (!saving) onRemove(size) }}>{i18n.t('Delete {name}', { name })}</button>}
      </fieldset>
    })}
    {!saving && <SizeProblem problem={problem} />}
    <div className="admin-two mt-1">
      <button type="button" className="admin-button" aria-disabled={saving || (!count && !problem)}
        onClick={() => { if (!saving) onChange({ product, values: {} }) }}>{i18n.t('Undo')}</button>
      <button className="admin-button admin-go" aria-disabled={idle}>{saving ? i18n.t('Saving...') : i18n.t('{count, plural, =0 {No changes} one {Save change} other {Save # changes}}', { count })}</button>
    </div>
    {children}
  </form>
}
