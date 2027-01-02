import { useEffect, useRef, useState } from 'react'
import { useLingui } from '@lingui/react'
import { Button } from '../../components/Button'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Input } from '../../components/Input'
import { Price } from '../../components/Price'
import { Sheet } from '../../components/Sheet'
import { useAuth } from '../../contexts/AuthContext'
import { createDraftOrder, getDraftOptions, HttpError } from '../../lib/api'
import { getDraftAddresses, type DraftAddress } from '../../lib/api/admin'
import { focusInView } from '../../lib/focusInView'
import { formatAddress } from '../../lib/formatAddress'
import { withLock } from '../../lib/locks'
import { formatKWD, lineFils } from '../../lib/pricing'
import { UnsavedChanges } from './UnsavedChanges'

// Keep this tab's unanswered attempt even if another tab already saw its receipt.
const attempts = new Map<string, string>()

function manualOrderAttempt(key: string) {
  return withLock(key, {}, async () => {
    let prior = attempts.get(key) ?? null
    try { prior ??= sessionStorage.getItem(key) } catch { /* Storage is optional. */ }
    // Older versions kept an unscoped ID. Recover it only in this tab, never in shared storage.
    try { prior ??= sessionStorage.getItem('manual-order-attempt') } catch { /* Storage is optional. */ }
    try {
      const shared = localStorage.getItem(key)
      prior ??= shared?.split(':')[0] ?? null
      // A delayed refusal of the first request cannot rule out a save by this tab.
      if (prior && shared === prior) localStorage.setItem(key, `${prior}:retry`)
    } catch { /* Storage is optional. */ }
    const attempt = prior ?? crypto.randomUUID()
    attempts.set(key, attempt)
    try {
      sessionStorage.setItem(key, attempt)
      sessionStorage.removeItem('manual-order-attempt')
    } catch { /* Storage is optional. */ }
    try { if (!prior) localStorage.setItem(key, attempt) } catch { /* Storage is optional. */ }
    return { attempt, retrying: prior !== null }
  })
}

/** Stops waiting for the answer after ten seconds. The request itself continues, because it may still save the order. */
function answerInTime<T>(request: Promise<T>) {
  return Promise.race([request, new Promise<never>((_, reject) => { setTimeout(() => reject(new Error('No answer yet')), 10_000) })])
}

function endManualOrderAttempt(key: string, attempt: string, refused = false) {
  return withLock(key, {}, async () => {
    if (attempts.get(key) === attempt) attempts.delete(key)
    try { if (sessionStorage.getItem(key) === attempt) sessionStorage.removeItem(key) } catch { /* Storage is optional. */ }
    try {
      const shared = localStorage.getItem(key)
      if (shared === attempt || (!refused && shared === `${attempt}:retry`)) localStorage.removeItem(key)
    } catch { /* Storage is optional. */ }
  })
}

/** Keeps the products and notes when staff close the sheet and open it again. */
export function ManualOrder({ locale, canSetWholesale, onSaved, refresh }: { locale: string; canSetWholesale: boolean; onSaved: (message: string) => void; refresh: () => void }) {
  const { i18n } = useLingui()
  const { user, token, checkSession } = useAuth()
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
  // Keep the customer's original setting separate from the price choice and product refreshes.
  const [draftUser, setDraftUser] = useState<typeof users[number]>()
  const [wholesale, setWholesale] = useState(false)
  const [cash, setCash] = useState(false)
  // Undefined while loading, null when the addresses could not be loaded.
  const [addresses, setAddresses] = useState<DraftAddress[] | null>()
  const [draftAddress, setDraftAddress] = useState<number>()
  const selectedAddress = addresses?.find(address => address.id === draftAddress)
  const addressRequest = useRef(0)
  const draftForm = useRef<HTMLFieldSetElement>(null)
  useEffect(() => {
    // The Retry button disappears while addresses load and takes keyboard focus with it.
    if (addresses !== undefined && document.activeElement === document.body) {
      focusInView(draftForm.current?.querySelector<HTMLElement>('[role=alert] button, [name=draftAddress]:checked')
        ?? draftForm.current?.querySelector<HTMLElement>('[name=draftAddress], [name=draftPayment]:checked'))
    }
  }, [addresses])
  const [draftItems, setDraftItems] = useState<Array<{ product_id: string; variant_id: string; quantity: string }>>([{ product_id: '', variant_id: '', quantity: '1' }])
  const [draftNotes, setDraftNotes] = useState('')
  const unsaved = !!draftNotes.trim() || draftItems.some(item => item.product_id || item.quantity !== '1') || (shown && !!draftUser)
  const units = draftItems.map(item => {
    const product = products.find(p => p.id === Number(item.product_id))
    const sizes = variantOptions[Number(item.product_id)]
    const variant = sizes?.find(v => v.id === Number(item.variant_id))
    const line = item.variant_id || sizes ? variant : product
    const price = wholesale ? line?.wholesale_price : line?.price
    const original = wholesale ? line?.wholesale_list_price : line?.list_price
    return price == null || !product ? null : {
      price, list_price: original ?? null,
      product_name_en: product.name_en, product_name_ar: product.name_ar, product_sku: product.sku,
      size_en: variant?.name_en ?? product.volume ?? '',
      size_ar: variant?.name_ar ?? product.volume ?? '',
    }
  })
  // A select with a stale ID displays its first option, even though staff never chose it.
  const missing = options ? draftItems.findIndex((item, i) => item.product_id && !units[i]) : -1
  const missingMessage = missing < 0 ? '' : variantOptions[Number(draftItems[missing].product_id)]
    ? i18n.t('Choose a size for product {line}. The previous size is unavailable.', { line: missing + 1 })
    : i18n.t('Select product {line} again. The previous size is unavailable.', { line: missing + 1 })
  const subtotal = units.reduce((sum, unit, i) => sum + lineFils(unit?.price ?? 0, Number(draftItems[i].quantity)), 0) / 1000
  const [draftError, setDraftError] = useState('')
  const reviewItems = useRef(false)
  useEffect(() => {
    if (savingDraft || !reviewItems.current) return
    reviewItems.current = false
    focusInView(draftForm.current?.querySelector('[role=alert]'))
  }, [savingDraft])
  const [createdOrder, setCreatedOrder] = useState<{ id: number; key: string; attempt: string } | null>(null)
  function selectCustomer(customer: typeof draftUser) {
    setDraftUser(customer)
    setWholesale(!!customer?.is_wholesale)
  }

  const optionsRequest = useRef(0)
  function openDraftForm() {
    const request = ++optionsRequest.current
    setOptions(undefined)
    if (!draftItems.some(item => item.product_id)) {
      selectCustomer(undefined)
      setCash(false)
    }
    setShown(true)
    setDraftError('')
    getDraftOptions().then(data => {
      if (request !== optionsRequest.current) return
      setOptions(data)
      if (draftUser && !data.users.some(user => user.id === draftUser.id)) {
        selectCustomer(undefined)
        setCash(false)
      }
    }).catch(() => { if (request === optionsRequest.current) setDraftError(i18n.t('Failed to load data')) })
  }

  function loadAddresses(userId: number) {
    const request = ++addressRequest.current
    setAddresses(undefined)
    if (!userId) return
    getDraftAddresses(userId).then(list => {
      if (request !== addressRequest.current) return
      setAddresses(list)
      // Only default for a new customer. A refresh can remove the destination staff chose.
      setDraftAddress(id => id ?? list[0]?.id)
      if (!list.length) setCash(false)
    }).catch(() => { if (request === addressRequest.current) setAddresses(null) })
  }

  function draftRefusal(code: string) {
    switch (code) {
      case 'CASH_ADDRESS': return i18n.t('Cash on delivery is only available for verified Kuwait addresses.')
      case 'CASH_BLOCKED': return i18n.t('Cash on delivery is blocked for this phone number after two refused deliveries. Choose online payment.')
      case 'CASH_LIMIT': return i18n.t('Cash on delivery is unavailable for this order total. Choose online payment.')
      case 'CASH_PHONE':
      case 'INVALID_PHONE': return i18n.t('Phone number is required for delivery')
      case 'INVALID_ADDRESS': return i18n.t('The delivery address changed or was removed. Check the address and try again.')
      default: return null
    }
  }

  const addItemButton = useRef<HTMLButtonElement>(null)
  function addDraftItem() {
    setDraftItems([...draftItems, { product_id: '', variant_id: '', quantity: '1' }])
  }

  function removeDraftItem(idx: number) {
    setDraftItems(draftItems.filter((_, i) => i !== idx))
    if (draftError === i18n.t('Fill all products and quantities')) setDraftError('')
    addItemButton.current?.focus()
  }

  // Products with sizes require a size on every line.
  function selectDraftProduct(idx: number, productId: string) {
    const next = [...draftItems]
    const firstVariant = variantOptions[Number(productId)]?.[0]
    next[idx] = { ...next[idx], product_id: productId, variant_id: firstVariant ? String(firstVariant.id) : '' }
    setDraftItems(next)
  }

  async function handleDraftSubmit() {
    if (draftInFlight.current || !user) return
    if (missing >= 0) {
      focusInView(draftForm.current?.querySelector('select[aria-invalid=true]'))
      return
    }
    if (!draftUser) { setDraftError(i18n.t('Select a customer')); return }
    if (!addresses) { setDraftError(i18n.t('Wait for the saved addresses to load. If they fail to load, select Retry.')); return }
    if (!selectedAddress) return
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
    const key = `manual-order-attempt:${user.id}`
    const pending = await manualOrderAttempt(key).catch(() => null)
    if (!pending || !open.current || (token && !checkSession())) {
      draftInFlight.current = false
      setSavingDraft(false)
      setDraftError(i18n.t('Failed to create order'))
      return
    }
    const { attempt, retrying } = pending
    answerInTime(createDraftOrder({
      attempt,
      user_id: draftUser.id,
      expected_is_wholesale: !!draftUser.is_wholesale,
      price_type: wholesale ? 'wholesale' : 'retail', expected_subtotal: subtotal,
      payment_method: cash ? 'cash_on_delivery' : 'online', address_id: selectedAddress.id,
      expected_address: selectedAddress,
      expected_prices: units.filter(unit => unit !== null),
      items,
      notes: draftNotes || undefined,
    })).then(async order => {
      // If staff left this screen, a newer form may be using the same attempt and still not know its result.
      if (!open.current) return
      await endManualOrderAttempt(key, attempt)
      onSaved(order.already_created ? i18n.t('Order #{id} was already saved. We did not create a second order.', { id: order.id })
        : i18n.t('Order #{id} created.', { id: order.id }))
      setShown(false)
      setDraftUser(undefined)
      setDraftItems([{ product_id: '', variant_id: '', quantity: '1' }])
      setDraftNotes('')
    }).catch(async e => {
      const status = e instanceof HttpError ? e.status : 500
      const refused = status < 500 && status !== 409
      // A refusal covers only these details. An earlier try can still be on its way to the server.
      const earlier = retrying && status === 400 ? ` ${i18n.t('The order may still be saved with the original details. To check, use those details and tap Create Order.')}` : ''
      if (refused && !retrying && open.current) await endManualOrderAttempt(key, attempt, true)
      const saved = e instanceof HttpError && e.message === 'ORDER_ALREADY_CREATED' ? (e.data as { id?: number } | undefined)?.id : undefined
      const refusal = e instanceof Error ? draftRefusal(e.message) : null
      if (refusal) {
        setDraftError(refusal + earlier)
        if (e.message === 'INVALID_ADDRESS') {
          // WebKit takes focus from a disabled button only when it next draws the page, which can be after this answer.
          // Release it here, so focus always moves to the reloaded addresses.
          createButton.current?.blur()
          loadAddresses(draftUser.id)
        }
      } else if (e instanceof Error && ['WHOLESALE_CHANGED', 'CHECKOUT_PRODUCT_CHANGED', 'CHECKOUT_SIZE_CHANGED', 'CHECKOUT_TOTAL_CHANGED'].includes(e.message)) {
        reviewItems.current = true
        try {
          const updated = await getDraftOptions()
          setOptions(updated)
          if (e.message === 'WHOLESALE_CHANGED') selectCustomer(updated.users.find(user => user.id === draftUser.id))
          const warning = e.message === 'WHOLESALE_CHANGED' ? i18n.t('The price type for this customer changed. Review sizes and prices before saving.')
            : e.message === 'CHECKOUT_PRODUCT_CHANGED' ? i18n.t('A product name or SKU changed. Review the products before saving.')
            : e.message === 'CHECKOUT_SIZE_CHANGED' ? i18n.t('A size changed. Review sizes and prices before saving.')
            : i18n.t('Prices changed. Review sizes and prices before saving.')
          setDraftError(warning + earlier)
        } catch { setDraftError(i18n.t('Failed to load data') + earlier) }
      } else if (saved) {
        setCreatedOrder({ id: saved, key, attempt })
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
      {createdOrder && (
        <ConfirmDialog
          message={i18n.t('We already saved order #{id}. Create a second order with the details now in the form?', { id: createdOrder.id })}
          onConfirm={async () => {
            setCreatedOrder(null)
            await endManualOrderAttempt(createdOrder.key, createdOrder.attempt)
            handleDraftSubmit()
          }}
          onCancel={() => {
            setCreatedOrder(null)
            // Saving disables this button, so the dialog cannot return focus to it.
            createButton.current?.focus()
          }}
        />
      )}
    </UnsavedChanges>
    <Button onClick={openDraftForm} variant="secondary" className="min-h-12 max-w-full px-3! py-1.5! rounded-none! border-ink-muted! font-semibold">{i18n.t('Manual order')}</Button>
    {shown && <Sheet title={i18n.t('Manual order')} locked={savingDraft} onClose={() => setShown(false)}>
      <fieldset ref={draftForm} disabled={savingDraft} className="min-w-0 space-y-3">
        <select aria-label={i18n.t('Select a customer')} value={draftUser?.id ?? ''} onChange={e => {
          selectCustomer(users.find(u => u.id === Number(e.target.value)))
          setCash(false)
          setDraftAddress(undefined)
          loadAddresses(Number(e.target.value))
        }} className="px-3 py-2 min-h-11 border border-ink-muted bg-surface-raised text-sm w-full">
          <option value="">{i18n.t('Select a customer')}</option>
          {users.map((u) => <option key={u.id} value={u.id}>{locale === 'ar' ? u.name_ar : u.name_en} ({u.email})</option>)}
        </select>
        {draftUser && <fieldset className="min-w-0 wrap-anywhere">
          <legend>{i18n.t('Delivery Address')}</legend>
          {addresses === null ? <div role="alert" className="flex flex-wrap items-center gap-x-3 text-sm text-destructive">
            {i18n.t('Could not load the saved addresses.')}
            <Button variant="ghost" className="min-h-11 min-w-11 underline" onClick={() => loadAddresses(draftUser.id)}>{i18n.t('Retry')}</Button>
          </div> : !addresses ? <p role="status" className="text-sm py-3">{i18n.t('Loading...')}</p>
          : !addresses.length ? <p className="text-sm py-3">{i18n.t('This customer has no saved addresses in Kuwait. Ask them to save one. Clear the customer field, then select the customer again.')}</p>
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
                <select aria-label={i18n.t('Product {line}', { line: idx + 1 })} aria-invalid={missing === idx && !variantOptions[Number(item.product_id)]}
                  value={!units[idx] && !variantOptions[Number(item.product_id)] ? '' : item.product_id} onChange={(e) => selectDraftProduct(idx, e.target.value)} className="min-w-0 min-h-11 px-3 py-2 border border-ink-muted bg-surface-raised text-sm flex-[1_1_10rem]">
                  <option value="">{i18n.t('Select product...')}</option>
                  {products.map((p) => <option key={p.id} value={p.id}>{locale === 'ar' ? p.name_ar : p.name_en}</option>)}
                </select>
                <Input aria-label={i18n.t('Quantity {line}', { line: idx + 1 })} type="number" value={item.quantity} onChange={(e) => {
                  const next = [...draftItems]
                  next[idx] = { ...next[idx], quantity: e.target.value }
                  setDraftItems(next)
                }} placeholder={i18n.t('Qty')} className="min-w-0 min-h-11 max-w-full flex-[0_0_5rem]" />
                {draftItems.length > 1 && (
                  <button type="button" className="admin-link text-destructive min-w-11" onClick={() => removeDraftItem(idx)}
                    aria-label={i18n.t('Remove {name}', { name: i18n.t('Product {line}', { line: idx + 1 }) })}>{i18n.t('Remove')}</button>
                )}
              </div>
              {item.product_id && (variantOptions[Number(item.product_id)]?.length ?? 0) > 0 && (
                <select aria-label={i18n.t('Size {line}', { line: idx + 1 })} aria-invalid={missing === idx} value={units[idx] ? item.variant_id : ''} onChange={(e) => {
                  const next = [...draftItems]
                  next[idx] = { ...next[idx], variant_id: e.target.value }
                  setDraftItems(next)
                }} className="max-w-full min-h-11 px-3 py-2 border border-ink-muted bg-surface-raised text-sm flex-1">
                  {!units[idx] && <option value="" disabled>{i18n.t('Choose a size')}</option>}
                  {variantOptions[Number(item.product_id)]?.map((v) => (
                    <option key={v.id} value={v.id}>{locale === 'ar' ? v.name_ar : v.name_en}</option>
                  ))}
                </select>
              )}
              {units[idx]?.product_sku && <p className="wrap-anywhere">{i18n.t('SKU')}: <bdi>{units[idx].product_sku}</bdi></p>}
              {!item.variant_id && units[idx]?.size_en && <p><bdi>{units[idx].size_en}</bdi></p>}
              {units[idx] && <p>{i18n.t('Unit price')}: <Price item={units[idx]} /></p>}
            </div>
          ))}
          <Button ref={addItemButton} onClick={addDraftItem} variant="ghost" className="min-h-11">+ {i18n.t('Add item')}</Button>
        </div>
        <Input type="text" className="min-h-11" aria-label={i18n.t('Notes (optional)')} value={draftNotes} onChange={(e) => setDraftNotes(e.target.value)} placeholder={i18n.t('Notes (optional)')} />
        {missing < 0 && <p className="font-semibold">{i18n.t('Subtotal')}: <bdi>{formatKWD(subtotal)}</bdi></p>}
        {(missingMessage || draftError) && <p role="alert" tabIndex={-1} className="text-sm text-destructive">{missingMessage} {draftError}</p>}
        <Button ref={createButton} onClick={handleDraftSubmit} disabled={!options || (!!draftUser && !selectedAddress)} className="w-full min-h-12 px-3! rounded-none! disabled:opacity-60">{i18n.t('Create Order')}</Button>
      </fieldset>
    </Sheet>}
  </>
}
