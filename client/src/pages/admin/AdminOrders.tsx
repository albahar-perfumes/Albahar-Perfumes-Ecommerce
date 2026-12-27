import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { getAdminOrders, updateOrderStatus, markOrderPaid, createDraftOrder, getDraftOptions, dispatchDelivery, checkDelivery, refreshDelivery, confirmBookingAbsent, HttpError } from '../../lib/api'
import { useLocale } from '../../contexts/LocaleContext'
import { useAuth } from '../../contexts/AuthContext'
import { can, type AdminOrder } from '../../lib/types'
import { getDraftAddresses, receiveSettlements, type DraftAddress, type OrderFilters } from '../../lib/api/admin'
import { useLingui } from '@lingui/react'
import { ORDER_STATUSES } from '../../lib/config'
import { deliveryLabel, statusLabel } from '../../lib/orderLabels'
import { formatAddress } from '../../lib/formatAddress'
import { formatKWD, lineFils } from '../../lib/pricing'
import { Price } from '../../components/Price'
import { Seo } from '../../components/Seo'
import { Button } from '../../components/Button'
import { Input } from '../../components/Input'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { PageState } from '../../components/PageState'
import { OrderCard, type OrderResult } from './OrderCard'
import { useAdminPage } from '../../hooks/useAdminFetch'
import { AdminPagination } from '../../components/AdminPagination'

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

/** WebKit can focus a control without scrolling to it when the page changes at the same time. */
function focusInView(target?: HTMLElement | null) {
  target?.focus()
  target?.scrollIntoView({ block: 'center', behavior: 'instant' })
}

export function AdminOrders() {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { user } = useAuth()
  const canSettle = can(user, 'mark_settlements_received')
  const canView = can(user, 'view_orders')
  const canCreate = can(user, 'create_manual_orders')
  // Today and the customer screens link to the orders they are about.
  const [params] = useSearchParams()
  const linked: Pick<OrderFilters, 'view' | 'q'> = { ...params.get('view') === 'settlement' && { view: 'settlement' }, ...params.get('q') && { q: params.get('q')! } }
  const [chosen, setFilters] = useState<OrderFilters>({ status: 'all', payment_method: 'all', payment_status: 'all', settlement_status: 'all' })
  const filters = { ...chosen, ...linked }
  const [results, setResults] = useState<Record<number, OrderResult | undefined>>({})
  const reads = useRef(0)
  const setResult = (id: number, result?: OrderResult) => {
    const after = reads.current
    setResults(previous => ({ ...previous, [id]: result && { ...result, after } }))
  }
  // Each read drops the results it contradicts. A filter can remove the order that just changed, so
  // the first read after a success also keeps the result of an order that is no longer listed.
  function checkResults(list: AdminOrder[], started: number) {
    setResults(previous => Object.fromEntries(Object.entries(previous).flatMap(([id, result]) => {
      if (result && started <= (result.after ?? 0)) return [[id, result]]
      const now = list.find(o => o.id === Number(id))
      const keep = result && (now ? result.agrees(now) : !result.read && !result.failed)
      return keep ? [[id, { ...result, read: true }]] : []
    })))
  }
  const { data: orders, loading, error, reload: load, refresh, refreshFailed, pagination } = useAdminPage(
    async (page, signal) => {
      if (!canView) return { data: [], total: 0 }
      const started = ++reads.current
      const response = await getAdminOrders(page, signal, filters)
      // An empty later page is followed by a read of the last page that has orders.
      if (!signal.aborted && (page === 1 || response.data.length)) checkResults(response.data, started)
      return response
    },
    i18n.t('Failed to load orders'), JSON.stringify({ canView, filters })
  )
  const [selected, setSelected] = useState<number[]>([])
  const [settling, setSettling] = useState(false)
  const [notice, setNotice] = useState('')
  const latestOrders = useRef(orders)
  useEffect(() => { latestOrders.current = orders }, [orders])
  const removedResults = Object.entries(results).flatMap(([id, result]) =>
    result?.read && !orders.some(o => o.id === Number(id)) ? [result.text] : []).join(' ')
  const removedResult = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (removedResults && document.activeElement === document.body) focusInView(removedResult.current)
  }, [removedResults])
  const pendingSelection = orders.filter(o => o.settlement_status === 'pending' && selected.includes(o.id))
  const selectedPendingIds = pendingSelection.map(o => o.id)
  const latestOrder = pendingSelection.map(o => o.created_at).sort().at(-1)
  const kuwaitDate = (date: Date) => date.toLocaleDateString('sv-SE', { timeZone: 'Asia/Kuwait' })

  function changePage(page: number) {
    setSelected([])
    setNotice('')
    setResults({})
    pagination.setPage(page)
  }

  function filterBy(field: keyof typeof filters, value: string) {
    changePage(1)
    setFilters({ ...chosen, [field]: value })
  }

  async function settle(date: string) {
    if (settling || !selectedPendingIds.length) return
    setSettling(true)
    try {
      await receiveSettlements(selectedPendingIds, date)
      setNotice(i18n.t('Settlement recorded.'))
    } catch {
      setNotice(i18n.t('Could not confirm the settlement. Check the orders before trying again.'))
    } finally {
      setSelected([])
      setSettling(false)
      load()
    }
  }
  const [showDraft, setShowDraft] = useState(false)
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
  const units = draftItems.map(item => {
    const line = item.variant_id ? variants.find(v => v.id === Number(item.variant_id)) : products.find(p => p.id === Number(item.product_id))
    const price = wholesale ? line?.wholesale_price : line?.price
    const original = wholesale ? line?.wholesale_list_price : line?.list_price
    return price == null ? null : { price, list_price: original ?? null }
  })
  const subtotal = units.reduce((sum, unit, i) => sum + lineFils(unit?.price ?? 0, Number(draftItems[i].quantity)), 0) / 1000
  const [draftError, setDraftError] = useState('')
  const [createdOrderId, setCreatedOrderId] = useState<number | null>(null)
  const [confirmCancelId, setConfirmCancelId] = useState<number | null>(null)
  const [confirmMarkPaidId, setConfirmMarkPaidId] = useState<number | null>(null)
  const [dispatching, setDispatching] = useState<number[]>([])
  const startCourier = (id: number) => setDispatching(ids => [...ids, id])
  const endCourier = (id: number) => setDispatching(ids => ids.filter(other => other !== id))
  const [branches, setBranches] = useState<Record<number, string>>({})
  const [cancellingOrderId, setCancellingOrderId] = useState<number | null>(null)
  const [dispatchError, setDispatchError] = useState<Record<number, string>>({})
  const [advanceError, setAdvanceError] = useState('')

  function advanceStatus(orderId: number, current: string) {
    const next = nextOrderStatus(current)
    if (next) updateOrderStatus(orderId, next).then(load).catch(() => setAdvanceError(i18n.t('Update failed')))
  }

  function nextOrderStatus(s: string) {
    switch (s) {
      case 'placed': case 'delivery_failed': return 'confirmed'
      case 'packed': return 'dispatched'
      case 'dispatched': return 'delivered'
      default: return null
    }
  }

  function openDraftForm() {
    setOptions(undefined)
    setDraftUser('')
    setWholesale(false)
    setCash(false)
    setShowDraft(true)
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
    setNotice('')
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
      if (order.already_created) setNotice(i18n.t('Order #{id} was already saved. We did not create a second order.', { id: order.id }))
      setShowDraft(false)
      setDraftUser('')
      setDraftItems([{ product_id: '', variant_id: '', quantity: '1' }])
      setDraftNotes('')
      load()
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

  function handleMarkPaid(orderId: number) {
    setConfirmMarkPaidId(orderId)
  }

  function handleDispatch(orderId: number, branchKey: string) {
    startCourier(orderId)
    setDispatchError((p) => { const n = { ...p }; delete n[orderId]; return n })
    dispatchDelivery(orderId, branchKey).then(() => {
      endCourier(orderId)
      setBranches(previous => {
        const next = { ...previous }
        delete next[orderId]
        return next
      })
      load()
    }).catch((e) => {
      setDispatchError((p) => ({ ...p, [orderId]: e instanceof Error ? e.message : i18n.t('Dispatch failed') }))
      endCourier(orderId)
      load()
    })
  }

  function branchDisplayName(key: string): string {
    switch (key) {
      case 'fahad': return i18n.t('Fahad Al Ahmad')
      case 'qurain': return i18n.t('Qurain')
      case 'bneid': return i18n.t('Bneid Al Qar')
      default: return key
    }
  }

  function cancelOrder(orderId: number) {
    setCancellingOrderId(orderId)
    setDispatchError((p) => { const n = { ...p }; delete n[orderId]; return n })
    updateOrderStatus(orderId, 'cancelled').catch((e) => {
      const message = e instanceof HttpError && e.status === 502 ? e.message : i18n.t('Update failed')
      setDispatchError(p => ({ ...p, [orderId]: message }))
    }).finally(() => {
      setCancellingOrderId(null)
      load()
    })
  }

  async function refreshCourier(order: AdminOrder) {
    const { id } = order
    const shows = (...statuses: (string | undefined)[]) => (now: AdminOrder) =>
      now.booking_reference === order.booking_reference && statuses.includes(now.delivery_status)
    startCourier(id)
    setResult(id)
    setDispatchError(p => ({ ...p, [id]: '' }))
    try {
      const { changed, delivery_status } = await refreshDelivery(id)
      // The list can move on while Armada answers. Then this answer is the older of the two.
      const now = latestOrders.current.find(o => o.id === id)
      if (now && shows(order.delivery_status, delivery_status)(now)) setResult(id, { agrees: shows(delivery_status),
        text: changed ? i18n.t('Order {id}: Armada now shows "{status}".', { id, status: deliveryLabel(delivery_status) })
          : i18n.t('Order {id}: Armada shows no change in delivery status.', { id }) })
    } catch (e) {
      setResult(id, e instanceof HttpError && e.message === 'ARMADA_UNCONFIRMED'
        ? { failed: true, agrees: shows(order.delivery_status),
          text: i18n.t('Could not confirm the delivery status with Armada. Nothing changed on this order. Try again.') }
        : { failed: true, agrees: () => true, text: i18n.t('Refresh the order and check its history before trying again.') })
    }
    endCourier(id)
    refresh()
  }

  async function resolveBooking(orderId: number, request: Promise<null>) {
    startCourier(orderId)
    try {
      await request
      setDispatchError(p => ({ ...p, [orderId]: '' }))
    } catch {
      setDispatchError(p => ({ ...p, [orderId]: i18n.t('Could not confirm this booking with Armada.') }))
    } finally { endCourier(orderId); load() }
  }

  return (
    // Keep the settlement form in view only if the notice, cookie prompt and an order also fit.
    // Otherwise a negative offset lets the form scroll away and removes the extra scroll margin on controls.
    <div className="[--settlement-room:calc((100dvh-36rem-var(--admin-notice-height,0px)-var(--consent-height,0px))*99)]">
      <Seo title={i18n.t('Manage Orders')} />
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <h1 className="text-2xl font-semibold">{i18n.t('Orders')}</h1>
        <div className="flex flex-wrap gap-2">
          {canView && ['all', ...ORDER_STATUSES].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => filterBy('status', s)}
              aria-pressed={filters.status === s}
              className={`min-h-11 px-3 py-1 text-sm rounded-sm whitespace-nowrap ${
                filters.status === s ? 'bg-primary-dim/30 text-primary-text font-semibold' : 'hover:bg-surface'
              }`}
            >
              {statusLabel(s)}
            </button>
          ))}
          {canCreate && <Button disabled={savingDraft} onClick={showDraft ? () => setShowDraft(false) : openDraftForm} variant="secondary" className="max-w-full wrap-normal">
            {showDraft ? (i18n.t('Cancel')) : (i18n.t('Manual order'))}
          </Button>}
        </div>
      </div>

      {canView && <div className="flex flex-wrap gap-3 text-sm mb-4 [&_label]:max-w-full [&_select]:block [&_select]:max-w-full [&_select]:min-h-11 [&_select]:mt-1 [&_select]:p-2 [&_select]:rounded-sm [&_select]:border [&_select]:border-border [&_select]:bg-surface-raised">
        <label>{i18n.t('Payment method')}
          <select value={filters.payment_method} onChange={e => filterBy('payment_method', e.target.value)}>
            <option value="all">{statusLabel('all')}</option>
            <option value="cash_on_delivery">{i18n.t('Cash on delivery')}</option>
            <option value="online">{i18n.t('Online')}</option>
          </select>
        </label>
        <label>{i18n.t('Payment status')}
          <select value={filters.payment_status} onChange={e => filterBy('payment_status', e.target.value)}>
            {['all', 'pending', 'paid', 'refunded'].map(value => <option key={value} value={value}>{statusLabel(value)}</option>)}
          </select>
        </label>
        <label>{i18n.t('Settlement')}
          <select value={filters.settlement_status} onChange={e => filterBy('settlement_status', e.target.value)}>
            {['all', 'pending', 'received'].map(value => <option key={value} value={value}>{statusLabel(value)}</option>)}
          </select>
        </label>
      </div>}
      {canView && (linked.view || linked.q) && <p className="flex flex-wrap items-center gap-x-4 mb-3 font-semibold">
        {linked.view ? i18n.t('Pending settlements') : i18n.t('Orders matching "{query}"', { query: linked.q })}
        <Link to="/admin/orders" className="admin-link">{i18n.t('Clear this filter')}</Link>
      </p>}
      <p role="status" className="text-sm mb-3">{notice}</p>
      <p ref={removedResult} role="status" tabIndex={-1} className="text-sm mb-3 empty:sr-only">{removedResults}</p>
      {canSettle && !loading && !error && selectedPendingIds.length > 0 && (
        <form className="sticky top-[min(max(4rem,var(--admin-notice-height,0px)),var(--settlement-room))] z-10 bg-surface p-[min(0.75rem,3vw)] flex flex-wrap items-end gap-3 text-sm [html:has(.cookie-strip)_&_:is(button,input)]:scroll-mb-[-80px]" onFocus={event => {
          // With large text, the space kept above the cookie prompt leaves too little room below the notice, so these
          // controls give it up. Scroll after the browser does: Chromium scrolls to one part of the
          // date field, which then does not match :focus-visible. WebKit ignores a control that is partly covered.
          const { target } = event
          if (target.matches('[type=date], :focus-visible')) requestAnimationFrame(() => target.scrollIntoView({ block: 'nearest', behavior: 'instant' }))
        }} onSubmit={event => {
          event.preventDefault()
          void settle(String(new FormData(event.currentTarget).get('date')))
        }}>
          <label className="min-w-0 max-w-full">{i18n.t('Received date')}
            <input className="block max-w-full min-h-11 mt-1 p-[min(0.5rem,2vw)] rounded-sm border border-border bg-surface-raised" type="date" name="date" required
              min={latestOrder ? kuwaitDate(new Date(latestOrder.replace(' ', 'T') + 'Z')) : undefined}
              max={kuwaitDate(new Date())} disabled={settling} />
          </label>
          <Button disabled={settling} className="max-w-full wrap-normal px-[min(2rem,5vw)]! disabled:opacity-60">{i18n.t('Mark received')} ({selectedPendingIds.length})</Button>
        </form>
      )}
      {advanceError && <p className="text-sm text-destructive mb-4">{advanceError}</p>}

      {canCreate && showDraft && (
        <fieldset ref={draftForm} disabled={savingDraft} className="min-w-0 p-4 mb-6 rounded-md border border-border space-y-3">
          <h3 className="font-semibold">{i18n.t('Manual order')}</h3>
          <select aria-label={i18n.t('Select a customer')} value={draftUser} onChange={e => {
            setDraftUser(e.target.value)
            setWholesale(!!users.find(u => u.id === Number(e.target.value))?.is_wholesale)
            setCash(false)
            loadAddresses(Number(e.target.value))
          }} className="px-3 py-2 min-h-11 rounded-lg border border-border bg-surface-raised text-sm w-full">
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
          <p className="text-sm text-ink-muted">{i18n.t('This choice will apply to the customer’s next manual order.')}</p>
          <div className="space-y-2">
            {draftItems.map((item, idx) => (
              <div key={idx} className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  <select aria-label={i18n.t('Product {line}', { line: idx + 1 })} value={item.product_id} onChange={(e) => selectDraftProduct(idx, e.target.value)} className="min-w-0 px-3 py-2 rounded-lg border border-neutral-border bg-surface-raised text-sm flex-[1_1_10rem]">
                    <option value="">{i18n.t('Select product...')}</option>
                    {products.map((p) => <option key={p.id} value={p.id}>{locale === 'ar' ? p.name_ar : p.name_en}</option>)}
                  </select>
                  <Input aria-label={i18n.t('Quantity {line}', { line: idx + 1 })} type="number" value={item.quantity} onChange={(e) => {
                    const next = [...draftItems]
                    next[idx] = { ...next[idx], quantity: e.target.value }
                    setDraftItems(next)
                  }} placeholder={i18n.t('Qty')} className="min-w-0 max-w-full flex-[0_0_5rem]" />
                </div>
                {item.product_id && (variantOptions[Number(item.product_id)]?.length ?? 0) > 0 && (
                  <select aria-label={i18n.t('Size {line}', { line: idx + 1 })} value={item.variant_id} onChange={(e) => {
                    const next = [...draftItems]
                    next[idx] = { ...next[idx], variant_id: e.target.value }
                    setDraftItems(next)
                  }} className="max-w-full px-3 py-2 rounded-lg border border-neutral-border bg-surface-raised text-sm flex-1">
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
          <Input type="text" aria-label={i18n.t('Notes (optional)')} value={draftNotes} onChange={(e) => setDraftNotes(e.target.value)} placeholder={i18n.t('Notes (optional)')} />
          <p className="font-semibold">{i18n.t('Subtotal')}: <bdi>{formatKWD(subtotal)}</bdi></p>
          {draftError && <p role="alert" className="text-sm text-destructive">{draftError}</p>}
          <Button ref={createButton} onClick={handleDraftSubmit} className="max-w-full wrap-normal px-[min(2rem,5vw)]! disabled:opacity-60">{i18n.t('Create Order')}</Button>
        </fieldset>
      )}
      {canView && <PageState loading={loading} error={error}>
      <div className="flex items-center justify-end flex-wrap gap-x-3 text-sm">
        {refreshFailed && <p role="alert" className="text-destructive">
          {i18n.t('Order history may be out of date. Refresh it before sending again.')}
        </p>}
        <Button variant="ghost" className="min-h-11 underline" onClick={() => { setResults({}); refresh() }}>
          {refreshFailed ? i18n.t('Retry') : i18n.t('Refresh orders')}
        </Button>
      </div>
      <div className={`space-y-3${selectedPendingIds.length ? ' [&_:is(a,button,input,select,summary)]:scroll-mt-[clamp(0px,var(--settlement-room),14.5rem)]' : ''}`}>
        {(orders || []).map((order) => (
          <OrderCard
            key={order.id}
            order={order}
            selection={canSettle && order.settlement_status === 'pending' ? {
              checked: selected.includes(order.id), disabled: settling,
              toggle: () => {
                setNotice('')
                setSelected(ids => ids.includes(order.id) ? ids.filter(id => id !== order.id) : [...ids, order.id])
              },
            } : undefined}
            locale={locale}
            actions={{
              refresh,
              reload: (message = '') => {
                setDispatchError(previous => ({ ...previous, [order.id]: message }))
                load()
              },
              done: (text, payment) => {
                setDispatchError(previous => ({ ...previous, [order.id]: '' }))
                setResult(order.id, { text, agrees: now => now.payment_status === payment })
                refresh()
              },
              onRefreshCourier: () => refreshCourier(order),
              onAdvance: advanceStatus,
              onCancel: setConfirmCancelId,
              onMarkPaid: handleMarkPaid,
              onDispatch: handleDispatch,
              onCheck: (id, code) => resolveBooking(id, checkDelivery(id, code)),
              onAbsent: (id, reference, note) => resolveBooking(id, confirmBookingAbsent(id, reference, note)),
            }}
            statusLabel={statusLabel}
            nextOrderStatus={nextOrderStatus}
            branchDisplayName={branchDisplayName}
            branch={branches[order.id] ?? ''}
            setBranch={key => setBranches(previous => ({ ...previous, [order.id]: key }))}
            courierBusy={dispatching.includes(order.id)}
            cancellingOrderId={cancellingOrderId}
            dispatchError={dispatchError}
            result={results[order.id]}
          />
        ))}

      {(orders || []).length === 0 && (
          <p className="text-center py-12 text-ink-dim">{i18n.t('No orders found')}</p>
        )}
      </div>
      </PageState>}
      <AdminPagination {...pagination} setPage={changePage} />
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
      {confirmCancelId != null && (
        <ConfirmDialog
          message={i18n.t('Cancel this order and any booked delivery?')}
          onConfirm={() => {
            cancelOrder(confirmCancelId)
            setConfirmCancelId(null)
          }}
          onCancel={() => setConfirmCancelId(null)}
        />
      )}
      {confirmMarkPaidId != null && (
        <ConfirmDialog
          message={i18n.t('Mark this order as paid?')}
          onConfirm={() => {
            markOrderPaid(confirmMarkPaidId).then(load).catch(() => setAdvanceError(i18n.t('Update failed')))
            setConfirmMarkPaidId(null)
          }}
          onCancel={() => setConfirmMarkPaidId(null)}
        />
      )}
    </div>
  )
}

export default AdminOrders
