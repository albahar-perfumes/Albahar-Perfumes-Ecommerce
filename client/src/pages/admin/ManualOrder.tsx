import { useEffect, useRef, useState } from 'react'
import { useLingui } from '@lingui/react'
import { Button } from '../../components/Button'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Input } from '../../components/Input'
import { Price } from '../../components/Price'
import { Sheet } from '../../components/Sheet'
import { createDraftOrder, getDraftOptions, HttpError } from '../../lib/api'
import { getDraftAddresses, type DraftAddress } from '../../lib/api/admin'
import { focusInView } from '../../lib/focusInView'
import { formatAddress } from '../../lib/formatAddress'
import { formatKWD, lineFils } from '../../lib/pricing'
import { UnsavedChanges } from './UnsavedChanges'

// Keep the attempt ID across page reloads until we know whether the server saved the order.
// If the response is lost, the server uses the same ID to find the order on retry.
const ATTEMPT_KEY = 'manual-order-attempt'
let attemptInMemory: string | null = null

function manualOrderAttempt() {
  try { attemptInMemory ??= sessionStorage.getItem(ATTEMPT_KEY) } catch { /* Storage is optional. */ }
  // An attempt that is still here has no known result.
  const retrying = attemptInMemory !== null
  attemptInMemory ??= crypto.randomUUID()
  try { sessionStorage.setItem(ATTEMPT_KEY, attemptInMemory) } catch { /* Storage is optional. */ }
  return { attempt: attemptInMemory, retrying }
}

/** Stops waiting for the answer after ten seconds. The request itself continues, because it may still save the order. */
function answerInTime<T>(request: Promise<T>) {
  return Promise.race([request, new Promise<never>((_, reject) => { setTimeout(() => reject(new Error('No answer yet')), 10_000) })])
}

function endManualOrderAttempt() {
  attemptInMemory = null
  try { sessionStorage.removeItem(ATTEMPT_KEY) } catch { /* Storage is optional. */ }
}

/** Keeps the products and notes when staff close the sheet and open it again. */
export function ManualOrder({ locale, canSetWholesale, onSaved, refresh }: { locale: string; canSetWholesale: boolean; onSaved: (message: string) => void; refresh: () => void }) {
  const { i18n } = useLingui()
  const [shown, setShown] = useState(false)
  const draftInFlight = useRef(false)
  const createButton = useRef<HTMLButtonElement>(null)
  const open = useRef(true)
  useEffect(() => {
    open.current = true
    return () => { open.current = false }
  }, [])
  const [savingDraft, setSavingDraft] = useState(false)
  const [options, setOptions] = useState<Awaited<ReturnType<typeof getDraftOptions>>>()
  const { users = [], products = [], variants = [] } = options ?? {}
  const variantOptions: Record<number, typeof variants> = {}
  for (const variant of variants) (variantOptions[variant.product_id] ??= []).push(variant)
  const [draftUser, setDraftUser] = useState('')
  const [wholesale, setWholesale] = useState(false)
  const [cash, setCash] = useState(false)
  // Undefined while loading, null when the addresses could not be loaded.
  const [addresses, setAddresses] = useState<DraftAddress[] | null>()
  const [draftAddress, setDraftAddress] = useState<number>()
  const addressRequest = useRef(0)
  const draftForm = useRef<HTMLFieldSetElement>(null)
  useEffect(() => {
    // The Retry button disappears while addresses load and takes keyboard focus with it.
    if (addresses !== undefined && document.activeElement === document.body) {
      focusInView(draftForm.current?.querySelector<HTMLElement>('[role=alert] button, [name=draftAddress]:checked, [name=draftPayment]:checked'))
    }
  }, [addresses])
  const [draftItems, setDraftItems] = useState<Array<{ product_id: string; variant_id: string; quantity: string }>>([{ product_id: '', variant_id: '', quantity: '1' }])
  const [draftNotes, setDraftNotes] = useState('')
  // Closing the sheet discards the customer, so that choice counts only while the sheet is open.
  const unsaved = !!draftNotes.trim() || draftItems.some(item => item.product_id || item.quantity !== '1') || (shown && !!draftUser)
  const units = draftItems.map(item => {
    const line = item.variant_id ? variants.find(v => v.id === Number(item.variant_id)) : products.find(p => p.id === Number(item.product_id))
    const price = wholesale ? line?.wholesale_price : line?.price
    const original = wholesale ? line?.wholesale_list_price : line?.list_price
    return price == null ? null : { price, list_price: original ?? null }
  })
  const subtotal = units.reduce((sum, unit, i) => sum + lineFils(unit?.price ?? 0, Number(draftItems[i].quantity)), 0) / 1000
  const [draftError, setDraftError] = useState('')
  const [createdOrderId, setCreatedOrderId] = useState<number | null>(null)
  function openDraftForm() {
    setOptions(undefined)
    setDraftUser('')
    setWholesale(false)
    setCash(false)
    setShown(true)
    setDraftError('')
    getDraftOptions().then(setOptions).catch(() => setDraftError(i18n.t('Failed to load data')))
  }

  function loadAddresses(userId: number) {
    const request = ++addressRequest.current
    setAddresses(undefined)
    setDraftAddress(undefined)
    if (!userId) return
    getDraftAddresses(userId).then(list => {
      if (request !== addressRequest.current) return
      setAddresses(list)
      setDraftAddress(list[0]?.id)
      if (!list.length) setCash(false)
    }).catch(() => { if (request === addressRequest.current) setAddresses(null) })
  }

  function draftRefusal(code: string) {
    switch (code) {
      case 'CASH_ADDRESS': return i18n.t('Cash on delivery is only available for verified Kuwait addresses.')
      case 'CASH_BLOCKED': return i18n.t('Cash on delivery is blocked for this phone number after two refused deliveries. Choose online payment.')
      case 'CASH_LIMIT': return i18n.t('Cash on delivery is unavailable for this order total. Choose online payment.')
      case 'CASH_PHONE': return i18n.t("The customer's account has no valid phone number. Choose online payment.")
      case 'INVALID_ADDRESS': return i18n.t('This address is no longer saved. Check the delivery address and try again.')
      default: return null
    }
  }

  function addDraftItem() {
    setDraftItems([...draftItems, { product_id: '', variant_id: '', quantity: '1' }])
  }

  // Products with sizes require a size on every line.
  function selectDraftProduct(idx: number, productId: string) {
    const next = [...draftItems]
    const firstVariant = variantOptions[Number(productId)]?.[0]
    next[idx] = { ...next[idx], product_id: productId, variant_id: firstVariant ? String(firstVariant.id) : '' }
    setDraftItems(next)
  }

  function handleDraftSubmit() {
    if (draftInFlight.current) return
    if (!draftUser) { setDraftError(i18n.t('Select a customer')); return }
    if (!addresses) { setDraftError(i18n.t('Wait for the saved addresses to load. If they fail to load, select Retry.')); return }
    const items = draftItems.map((i) => ({
      product_id: Number(i.product_id),
      variant_id: i.variant_id ? Number(i.variant_id) : undefined,
      quantity: Number(i.quantity),
    }))
    if (items.some((i, index) => !i.product_id || !Number.isSafeInteger(i.quantity) || i.quantity < 1 || units[index] == null)) {
      setDraftError(i18n.t('Fill all products and quantities'))
      return
    }
    setDraftError('')
    draftInFlight.current = true
    setSavingDraft(true)
    const { attempt, retrying } = manualOrderAttempt()
    answerInTime(createDraftOrder({
      attempt,
      user_id: Number(draftUser),
      price_type: wholesale ? 'wholesale' : 'retail', expected_subtotal: subtotal,
      payment_method: cash ? 'cash_on_delivery' : 'online', address_id: draftAddress,
      expected_prices: units.filter(unit => unit !== null),
      items,
      notes: draftNotes || undefined,
    })).then(order => {
      // If staff left this screen, a newer form may be using the same attempt and still not know its result.
      if (!open.current) return
      endManualOrderAttempt()
      onSaved(order.already_created ? i18n.t('Order #{id} was already saved. We did not create a second order.', { id: order.id })
        : i18n.t('Order #{id} created.', { id: order.id }))
      setShown(false)
      setDraftUser('')
      setDraftItems([{ product_id: '', variant_id: '', quantity: '1' }])
      setDraftNotes('')
    }).catch(async e => {
      const status = e instanceof HttpError ? e.status : 500
      const refused = status < 500 && status !== 409
      // A refusal covers only these details. An earlier try can still be on its way to the server.
      const earlier = retrying && status === 400 ? ` ${i18n.t('The order may still be saved with the original details. To check, use those details and tap Create Order.')}` : ''
      if (refused && !retrying && open.current) endManualOrderAttempt()
      const saved = e instanceof HttpError && e.message === 'ORDER_ALREADY_CREATED' ? (e.data as { id?: number } | undefined)?.id : undefined
      const refusal = e instanceof Error ? draftRefusal(e.message) : null
      if (refusal) {
        setDraftError(refusal + earlier)
        if (e.message === 'INVALID_ADDRESS') {
          // WebKit takes focus from a disabled button only when it next draws the page, which can be after this answer.
          // Release it here, so focus always moves to the reloaded addresses.
          createButton.current?.blur()
          loadAddresses(Number(draftUser))
        }
      } else if (e instanceof Error && e.message === 'CHECKOUT_TOTAL_CHANGED') {
        setDraftError(i18n.t('Prices changed. Review the updated amounts before saving.') + earlier)
        try { setOptions(await getDraftOptions()) } catch { setDraftError(i18n.t('Failed to load data')) }
      } else if (saved) {
        setCreatedOrderId(saved)
        refresh()
      } else if (earlier) {
        setDraftError(i18n.t("These details weren't accepted.") + earlier)
        refresh()
      } else if (refused && !retrying) {
        setDraftError(i18n.t('Failed to create order'))
      } else {
        setDraftError(i18n.t('The order may already be saved. Tap Create Order again to check. This will not create a duplicate.'))
        refresh()
      }
    })
      .finally(() => {
        draftInFlight.current = false
        setSavingDraft(false)
      })
  }

  return <>
    <UnsavedChanges when={unsaved}>
      {createdOrderId != null && (
        <ConfirmDialog
          message={i18n.t('We already saved order #{id}. Create a second order with the details now in the form?', { id: createdOrderId })}
          onConfirm={() => {
            endManualOrderAttempt()
            setCreatedOrderId(null)
            handleDraftSubmit()
          }}
          onCancel={() => {
            setCreatedOrderId(null)
            // Saving disables this button, so the dialog cannot return focus to it.
            createButton.current?.focus()
          }}
        />
      )}
    </UnsavedChanges>
    <Button onClick={openDraftForm} variant="secondary" className="min-h-12 max-w-full px-3! py-1.5! rounded-none! border-ink-muted! font-semibold">{i18n.t('Manual order')}</Button>
    {shown && <Sheet title={i18n.t('Manual order')} locked={savingDraft} onClose={() => setShown(false)}>
      <fieldset ref={draftForm} disabled={savingDraft} className="min-w-0 space-y-3">
        <select aria-label={i18n.t('Select a customer')} value={draftUser} onChange={e => {
          setDraftUser(e.target.value)
          setWholesale(!!users.find(u => u.id === Number(e.target.value))?.is_wholesale)
          setCash(false)
          loadAddresses(Number(e.target.value))
        }} className="px-3 py-2 min-h-11 border border-ink-muted bg-surface-raised text-sm w-full">
          <option value="">{i18n.t('Select a customer')}</option>
          {users.map((u) => <option key={u.id} value={u.id}>{locale === 'ar' ? u.name_ar : u.name_en} ({u.email})</option>)}
        </select>
        {draftUser && <fieldset className="min-w-0 wrap-anywhere">
          <legend>{i18n.t('Delivery Address')}</legend>
          {addresses === null ? <div role="alert" className="flex flex-wrap items-center gap-x-3 text-sm text-destructive">
            {i18n.t('Could not load the saved addresses.')}
            <Button variant="ghost" className="min-h-11 min-w-11 underline" onClick={() => loadAddresses(Number(draftUser))}>{i18n.t('Retry')}</Button>
          </div> : !addresses ? <p role="status" className="text-sm py-3">{i18n.t('Loading...')}</p>
          : !addresses.length ? <p className="text-sm py-3">{i18n.t('This customer has no saved addresses. Only online payment is available.')}</p>
          : addresses.map(address => <label key={address.id} className="flex items-center min-h-11 py-1 gap-2">
            <input type="radio" name="draftAddress" checked={draftAddress === address.id} onChange={() => setDraftAddress(address.id)} />
            <span className="min-w-0 text-sm">
              <span className="font-semibold">{address.label || i18n.t('Address')}</span>{!!address.is_default && <span className="text-ink-muted"> {i18n.t('Default')}</span>}
              <span className="block text-ink-muted">{formatAddress(address, i18n.t('Blk'), i18n.t('Bldg'))}</span>
            </span>
          </label>)}
        </fieldset>}
        <fieldset className="flex flex-wrap gap-x-5 min-w-0" disabled={!draftUser}>
          <legend>{i18n.t('Payment method')}</legend>
          <label className="flex items-center min-h-11 gap-2"><input type="radio" name="draftPayment" checked={!cash} onChange={() => setCash(false)} />{i18n.t('Online')}</label>
          <label className="flex items-center min-h-11 gap-2"><input type="radio" name="draftPayment" checked={cash} disabled={!addresses?.length} onChange={() => setCash(true)} />{i18n.t('Cash on delivery')}</label>
        </fieldset>
        <fieldset className="flex flex-wrap gap-x-5 min-w-0" disabled={!draftUser}>
          <legend>{i18n.t('Price type')}</legend>
          <label className="flex items-center min-h-11 gap-2"><input type="radio" name="priceType" checked={!wholesale} onChange={() => setWholesale(false)} />{i18n.t('Retail')}</label>
          <label className="flex items-center min-h-11 gap-2"><input type="radio" name="priceType" checked={wholesale} onChange={() => setWholesale(true)} />{i18n.t('Wholesale')}</label>
        </fieldset>
        {canSetWholesale && <p className="text-sm text-ink-muted">{i18n.t('This choice will apply to the customer’s next manual order.')}</p>}
        <div className="space-y-2">
          {draftItems.map((item, idx) => (
            <div key={idx} className="space-y-2">
              <div className="flex flex-wrap gap-2">
                <select aria-label={i18n.t('Product {line}', { line: idx + 1 })} value={item.product_id} onChange={(e) => selectDraftProduct(idx, e.target.value)} className="min-w-0 min-h-11 px-3 py-2 border border-ink-muted bg-surface-raised text-sm flex-[1_1_10rem]">
                  <option value="">{i18n.t('Select product...')}</option>
                  {products.map((p) => <option key={p.id} value={p.id}>{locale === 'ar' ? p.name_ar : p.name_en}</option>)}
                </select>
                <Input aria-label={i18n.t('Quantity {line}', { line: idx + 1 })} type="number" value={item.quantity} onChange={(e) => {
                  const next = [...draftItems]
                  next[idx] = { ...next[idx], quantity: e.target.value }
                  setDraftItems(next)
                }} placeholder={i18n.t('Qty')} className="min-w-0 min-h-11 max-w-full flex-[0_0_5rem]" />
              </div>
              {item.product_id && (variantOptions[Number(item.product_id)]?.length ?? 0) > 0 && (
                <select aria-label={i18n.t('Size {line}', { line: idx + 1 })} value={item.variant_id} onChange={(e) => {
                  const next = [...draftItems]
                  next[idx] = { ...next[idx], variant_id: e.target.value }
                  setDraftItems(next)
                }} className="max-w-full min-h-11 px-3 py-2 border border-ink-muted bg-surface-raised text-sm flex-1">
                  {variantOptions[Number(item.product_id)]?.map((v) => (
                    <option key={v.id} value={v.id}>{locale === 'ar' ? v.name_ar : v.name_en}</option>
                  ))}
                </select>
              )}
              {units[idx] && <p>{i18n.t('Unit price')}: <Price item={units[idx]} /></p>}
            </div>
          ))}
          <Button onClick={addDraftItem} variant="ghost" className="min-h-11">+ {i18n.t('Add item')}</Button>
        </div>
        <Input type="text" className="min-h-11" aria-label={i18n.t('Notes (optional)')} value={draftNotes} onChange={(e) => setDraftNotes(e.target.value)} placeholder={i18n.t('Notes (optional)')} />
        <p className="font-semibold">{i18n.t('Subtotal')}: <bdi>{formatKWD(subtotal)}</bdi></p>
        {draftError && <p role="alert" className="text-sm text-destructive">{draftError}</p>}
        <Button ref={createButton} onClick={handleDraftSubmit} className="w-full min-h-12 px-3! rounded-none! disabled:opacity-60">{i18n.t('Create Order')}</Button>
      </fieldset>
    </Sheet>}
  </>
}
