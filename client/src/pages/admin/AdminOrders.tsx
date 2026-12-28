import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { useLingui } from '@lingui/react'
import { Link, useBlocker, useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom'
import { AdminPagination } from '../../components/AdminPagination'
import { Button } from '../../components/Button'
import { PageState } from '../../components/PageState'
import { Seo } from '../../components/Seo'
import { ShopIcon } from '../../components/shop/ShopIcon'
import { useAuth } from '../../contexts/AuthContext'
import { useLocale } from '../../contexts/LocaleContext'
import { useAdminPage } from '../../hooks/useAdminFetch'
import { getAdminOrder, getAdminOrders, type OrderFilters } from '../../lib/api/admin'
import { HttpError } from '../../lib/api/core'
import { linkedOrder } from '../../lib/adminPush'
import { ORDER_STATUSES } from '../../lib/config'
import { focusInView } from '../../lib/focusInView'
import { settlementLabel, statusLabel } from '../../lib/orderLabels'
import type { OrderForm, OrderStep } from '../../lib/orderSteps'
import { can as hasPermission, type AdminOrder, type OrderQueue, type Permission } from '../../lib/types'
import { ManualOrder } from './ManualOrder'
import { OrderRow } from './OrderRow'
import { OrderSheet } from './OrderSheet'
import { SettlementSheet } from './SettlementSheet'
import { DraftReport, type Draft } from './useDraft'
import { useOrderChanges } from './useOrderChanges'

const wideScreen = window.matchMedia('(min-width: 80rem)')
function useWideScreen() {
  return useSyncExternalStore(changed => {
    wideScreen.addEventListener('change', changed)
    return () => wideScreen.removeEventListener('change', changed)
  }, () => wideScreen.matches)
}

const lanes: OrderQueue[][] = [['pack', 'placed'], ['courier'], ['failed', 'refund'], ['settlement']]
const list: OrderQueue[][] = [['pack', 'failed', 'refund', 'courier', 'settlement', 'placed']]

type Linked = Pick<OrderFilters, 'view' | 'q'>

// The question must cover an open sheet. Closing it returns focus to the control staff were using.
function showOnTop(dialog: HTMLDialogElement) {
  dialog.showModal()
  return () => dialog.close()
}

/**
 * Today, the customer screens and notifications link to the orders they are about. Following a link starts the screen again.
 * A notification names one order, which opens even when the list does not include it.
 */
export function AdminOrders() {
  const [params] = useSearchParams()
  // Orders replaces its own address when staff leave a linked list or order. Every other change comes from a link or the browser's Back and Forward.
  const own = useNavigationType() === 'REPLACE'
  const view = params.get('view') === 'settlement' ? 'settlement' : 'queue', q = params.get('q')?.trim() ?? ''
  const order = linkedOrder(params.get('order'))
  const notified = !!useLocation().state?.notification
  const [notice, setNotice] = useState('')
  const [arrival, setArrival] = useState({ view, q, order, visit: 0 })
  if (arrival.view !== view || arrival.q !== q || arrival.order !== order) {
    setArrival({ view, q, order, visit: arrival.visit + (own ? 0 : 1) })
    // A notification can wait for a save. Staff still need to see what was saved.
    if (!own && !notified) setNotice('')
  }
  return <Orders key={arrival.visit} linked={{ view, q }} order={order} again={arrival.visit > 0} notice={notice} setNotice={setNotice} />
}

interface OrdersProps {
  linked: Linked
  order?: number
  again: boolean
  notice: string
  setNotice: (notice: string) => void
}

function Orders({ linked, order: linkedId, again, notice, setNotice }: OrdersProps) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { user } = useAuth()
  const wide = useWideScreen()
  const can = (permission: Permission) => hasPermission(user, permission)
  const canView = can('view_orders')
  const canSettle = canView && can('mark_settlements_received')
  const [filters, setFilters] = useState<OrderFilters>({ ...linked, status: 'all', payment_method: 'all', payment_status: 'all', settlement_status: 'all' })
  const [search, setSearch] = useState(linked.q)
  const [settling, setSettling] = useState(false)
  const [open, setOpen] = useState<{ order: AdminOrder; form?: OrderForm }>()
  const openId = useRef(linkedId)
  // The order a notification named, until it opens.
  const arriving = useRef(linkedId)
  // The owner can take a permission away while this screen is open.
  if (open && !canView) setOpen(undefined)
  if (settling && !canSettle) setSettling(false)
  const changes = useOrderChanges()
  const navigate = useNavigate()
  const { search: address } = useLocation()
  // A closed or refused order must not stay in the address. Reload and Forward would open it, and its next notification would lead nowhere new.
  function unlink() {
    const next = new URLSearchParams(address)
    if (!next.has('order')) return
    next.delete('order')
    void navigate({ search: next.toString() }, { replace: true, preventScrollReset: true })
  }

  const { data: orders, response, loading, error, reload, refresh, refreshFailed, pagination } = useAdminPage(
    async (page, signal) => {
      if (!canView) {
        openId.current = undefined
        arriving.current = undefined
        unlink()
        return { data: [], total: 0, queues: undefined, settlements: undefined }
      }
      const read = changes.startRead()
      const answer = await getAdminOrders(page, signal, filters)
      const id = openId.current
      // A change can move the open order out of this list. Staff still need to see what happened to it.
      const listed = answer.data.find(o => o.id === id)
      let current = listed
      if (id !== undefined && !listed) {
        try { current = await getAdminOrder(id, signal) } catch (error) {
          if (id !== arriving.current || !(error instanceof HttpError) || error.status !== 404) throw error
          // A notification can name an order that no longer exists. The list still loads.
          openId.current = arriving.current = undefined
          if (!signal.aborted) {
            setNotice(i18n.t('Order {number} was not found.', { number: id }))
            unlink()
          }
        }
      }
      // An empty later page is followed by a read of the last page that has orders.
      if (!signal.aborted && (page === 1 || answer.data.length)) {
        read(current && !listed ? [...answer.data, current] : answer.data)
        const first = current?.id === arriving.current
        if (first) arriving.current = undefined
        if (current) setOpen(previous => previous?.order.id === current.id ? { ...previous, order: current } : first ? { order: current } : previous)
      }
      return answer
    },
    i18n.t('Failed to load orders'), JSON.stringify({ canView, filters })
  )
  useEffect(() => { changes.refresh.current = refresh }, [changes.refresh, refresh])
  useEffect(() => {
    // Another notification about the open order shows what changed, without a second history entry.
    const update = (event: Event) => {
      const id = linkedOrder(new URL((event as CustomEvent<string>).detail, location.origin).searchParams.get('order'))
      // An earlier message must not stay beside the new screen. One that arrives while the notification waits for a save does.
      if (id === undefined || (id !== open?.order.id && id !== arriving.current)) return setNotice('')
      event.preventDefault()
      refresh()
    }
    window.addEventListener('notification-opened', update)
    return () => window.removeEventListener('notification-opened', update)
  }, [refresh, open, setNotice])

  // Opening a notification starts this screen again, which would discard what staff entered.
  const [drafts, setDrafts] = useState<Record<string, Draft | undefined>>({})
  const report = useCallback((form: string, draft?: Draft) => setDrafts(previous => ({ ...previous, [form]: draft })), [])
  const held = Object.values(drafts).filter(draft => draft !== undefined)
  const leaving = useBlocker(({ nextLocation, historyAction }) => historyAction === 'PUSH' && !!nextLocation.state?.notification && held.includes('unsaved'))
  // The notification waits while the draft is being saved, then continues. After a failure, staff still need to see what happened.
  const empty = held.length === 0
  useEffect(() => { if (leaving.state === 'blocked' && empty) leaving.proceed() }, [leaving, empty])
  const question = useId()

  function changePage(page: number) {
    setNotice('')
    changes.clear()
    pagination.setPage(page)
  }
  function show(next: Partial<OrderFilters>) {
    changePage(1)
    const chosen = { ...filters, ...next }
    setFilters(chosen)
    // Reloading must not bring back a linked list that staff have left. The new search stays out of the browser history.
    if (chosen.view !== linked.view || (linked.q && chosen.q !== linked.q)) void navigate('.', { replace: true, preventScrollReset: true })
  }
  const typed = search.trim()
  useEffect(() => {
    if (typed === filters.q) return
    const timer = setTimeout(() => show({ q: typed }), 300)
    return () => clearTimeout(timer)
  })

  function openOrder(order: AdminOrder, form?: OrderForm) {
    if (order.id !== openId.current) unlink()
    openId.current = order.id
    arriving.current = undefined
    setNotice('')
    if (changes.results[order.id]?.failed) changes.clear(order.id)
    setOpen({ order, form })
  }
  function close() {
    openId.current = arriving.current = undefined
    unlink()
    setOpen(undefined)
  }
  // An answer can arrive after staff moved on to another order or form. That one must stay open.
  function closeForm({ order, form }: { order: AdminOrder; form?: OrderForm }) {
    setOpen(previous => previous?.order.id === order.id && previous.form === form ? { ...previous, form: undefined } : previous)
  }
  function act(order: AdminOrder, step: OrderStep) {
    if (step === 'check') void changes.checkCourier(order)
    else if (step === 'retry' || step === 'advance') void changes.advance(order)
    else openOrder(order, step === 'booking' ? undefined : step)
  }

  // Results of orders that are no longer in this list.
  const removed = Object.entries(changes.results).flatMap(([id, result]) =>
    result?.read && Number(id) !== open?.order.id && !orders.some(o => o.id === Number(id)) ? [result.text] : []).join(' ')
  const message = [notice, removed].filter(Boolean).join(' ')
  const messageText = useRef<HTMLParagraphElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const covered = !!open || settling
  const wasCovered = useRef(again)
  useEffect(() => {
    // The control staff used can leave with its order. Without this, keyboard focus would start again at the top of the page.
    if (!covered && document.activeElement === document.body) {
      if (message) focusInView(messageText.current)
      else if (wasCovered.current) focusInView(heading.current)
    }
    wasCovered.current = covered
  }, [covered, message])

  const number = filters.q.replace(/^ALB-(?=\p{Nd}+$)/iu, '')
  const typedDigits = /\p{L}|@/u.test(number) ? '' : number.replace(/[٠-٩۰-۹]/g, d => String(d.charCodeAt(0) & 15)).replace(/\D/g, '')
  // Mark the same digits the server matched, without the international prefix.
  const digits = typedDigits.length > 8 ? typedDigits.replace(/^00/, '') : typedDigits
  const grouped = filters.view === 'queue' && !filters.q
  const row = (order: AdminOrder) => <OrderRow key={order.id} order={order} locale={locale} can={can} digits={filters.q ? digits : undefined}
    busy={changes.busy.includes(order.id)} result={open?.order.id === order.id ? undefined : changes.results[order.id]}
    open={() => openOrder(order)} act={step => act(order, step)} />

  function queueTitle(queue: OrderQueue) {
    switch (queue) {
      case 'pack': return i18n.t('To pack')
      case 'failed': return i18n.t('Delivery failed')
      case 'refund': return i18n.t('Refunds to complete')
      case 'courier': return i18n.t('With the courier')
      case 'settlement': return i18n.t('Pending settlements')
      case 'placed': return i18n.t('Awaiting payment')
    }
  }
  function group(queue: OrderQueue, first: boolean) {
    const count = response?.queues?.[queue] ?? 0
    const here = orders.filter(o => o.queue === queue)
    // Orders that wait for a refund first can still be part of a transfer, so staff may need this without orders in the group.
    const several = queue === 'settlement' && canSettle && (response?.settlements ?? 0) > 1
    if (!here.length && !several && !(wide && first)) return null
    return <section key={queue} aria-labelledby={`queue-${queue}`} className="mb-5">
      <div className="flex flex-wrap items-center gap-x-3 min-h-11">
        <h2 id={`queue-${queue}`} className={`flex-1 text-lg font-semibold ${queue === 'failed' && count ? 'text-destructive' : ''}`}>{queueTitle(queue)} {(count > 0 || !several) && <bdi>{count}</bdi>}</h2>
        {several && (
          <Button variant="ghost" className="min-h-11 text-sm font-semibold text-primary-text underline underline-offset-4" onClick={() => { setNotice(''); setSettling(true) }}>{i18n.t('Record several')}</Button>
        )}
      </div>
      {here.length > 0 ? <ul className="divide-y divide-border">{here.map(row)}</ul> : !count && !several && <p className="text-sm text-ink-muted">{i18n.t('No orders here.')}</p>}
    </section>
  }

  const select = (label: string, field: 'status' | 'payment_method' | 'payment_status' | 'settlement_status', options: [string, string][]) => (
    <label className="min-w-0">{label}
      <select value={filters[field]} onChange={e => show({ [field]: e.target.value })} className="block w-full min-h-12 mt-1 p-2 border border-ink-muted bg-surface-raised">
        {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
    </label>
  )
  const named = (values: readonly string[]) => ['all', ...values].map((value): [string, string] => [value, statusLabel(value)])

  return (
    <DraftReport value={report}>
      <Seo title={i18n.t('Manage Orders')} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-3">
        <h1 ref={heading} tabIndex={-1} className="flex-1 text-3xl font-display font-semibold outline-none">{i18n.t('Orders')}</h1>
        {can('create_manual_orders') && <ManualOrder locale={locale} canSetWholesale={can('edit_wholesale_prices')} refresh={refresh} onSaved={text => { setNotice(text); refresh() }} />}
      </div>

      {canView && <>
        <div className="grid gap-3 mb-2 xl:grid-cols-[minmax(0,26rem)_auto] xl:justify-start xl:items-center">
          <form role="search" className="relative" onSubmit={e => { e.preventDefault(); show({ q: typed }) }}>
            <span className="absolute start-3 inset-y-0 grid place-items-center text-ink-muted pointer-events-none"><ShopIcon name="search" /></span>
            <input type="search" autoComplete="off" enterKeyHint="search" value={search} onChange={e => setSearch(e.target.value)}
              aria-label={i18n.t('Order number or phone')} placeholder={i18n.t('Order number or phone')}
              className="w-full min-h-12 ps-11 pe-3 py-2 text-base border border-ink-muted bg-surface-raised placeholder:text-ink-muted placeholder:opacity-100" />
          </form>
          <div role="group" aria-label={i18n.t('Orders to show')} className="flex">
            {(['queue', 'all'] as const).map(view => <button key={view} type="button" aria-pressed={filters.view === view} onClick={() => show({ view })}
              className="flex-1 xl:flex-none min-h-11 px-4 py-1.5 text-sm font-semibold border border-ink-muted cursor-pointer aria-pressed:bg-primary-dim/30 aria-pressed:text-primary-text [&+button]:border-s-0">
              {view === 'queue' ? i18n.t('Work queue') : i18n.t('All orders')}
            </button>)}
          </div>
        </div>
        {filters.view === 'all' && <div className="grid grid-cols-[repeat(auto-fit,minmax(min(9rem,100%),1fr))] gap-3 max-w-4xl text-sm mb-2">
          {select(i18n.t('Fulfilment'), 'status', named(ORDER_STATUSES))}
          {select(i18n.t('Payment method'), 'payment_method', [['all', statusLabel('all')], ['cash_on_delivery', i18n.t('Cash on delivery')], ['online', i18n.t('Online')]])}
          {select(i18n.t('Payment status'), 'payment_status', named(['pending', 'paid', 'refunded']))}
          {select(i18n.t('Settlement'), 'settlement_status', ['all', 'pending', 'received'].map(value => [value, settlementLabel(value)]))}
        </div>}
        {(filters.view === 'settlement' || linked.q) && <div className="flex flex-wrap items-center gap-x-4 font-semibold">
          <h2>{filters.view === 'settlement' ? i18n.t('Pending settlements') : i18n.t('Orders matching "{query}"', { query: linked.q })}</h2>
          <Link to="/admin/orders" className="admin-link">{i18n.t('Clear this filter')}</Link>
          {filters.view === 'settlement' && canSettle && (response?.total ?? 0) > 1 && (
            <button type="button" className="admin-link" onClick={() => { setNotice(''); setSettling(true) }}>{i18n.t('Record several')}</button>
          )}
        </div>}
      </>}

      <p ref={messageText} role="status" tabIndex={-1} className="text-sm font-semibold py-1 empty:sr-only outline-none">{message}</p>

      {canView && <>
        <div className="flex items-center flex-wrap gap-x-3 text-sm">
          <p role="status" className="flex-1">{!loading && !error && filters.q && i18n.t('{count, plural, =0 {No orders match "{q}". Check what you entered.} one {# order found} other {# orders found}}', { count: response?.total ?? 0, q: filters.q })}</p>
          {refreshFailed && <p role="alert" className="text-destructive">{i18n.t('Order details may be out of date. Select Retry to refresh them.')}</p>}
          <Button variant="ghost" className="min-h-11 underline" onClick={() => { setNotice(''); changes.clear(); if (error) reload(); else refresh() }}>
            {refreshFailed || error ? i18n.t('Retry') : i18n.t('Refresh orders')}
          </Button>
        </div>
        <PageState loading={loading} error={error} empty={!orders.length && !filters.q} emptyMessage={grouped ? i18n.t('No orders need work right now.') : i18n.t('No orders found')}>
          {grouped ? <div className="grid xl:grid-cols-4 xl:divide-x xl:divide-border">
            {(wide ? lanes : list).map(queues => <div key={queues[0]} className="min-w-0 xl:px-4 xl:first:ps-0 xl:last:pe-0">{queues.map((queue, i) => group(queue, !i))}</div>)}
          </div> : <ul className="divide-y divide-border max-w-4xl">{orders.map(row)}</ul>}
        </PageState>
        <AdminPagination {...pagination} setPage={changePage} />
      </>}

      {open && <OrderSheet key={open.order.id} order={open.order} form={open.form} locale={locale} can={can} changes={changes}
        busy={changes.busy.includes(open.order.id)} result={changes.results[open.order.id]} outdated={refreshFailed || !!error}
        closeForm={() => closeForm(open)} act={step => act(open.order, step)}
        refresh={error ? reload : refresh} onClose={close} />}
      {settling && <SettlementSheet locale={locale} onClose={() => { setSettling(false); refresh() }} onRecorded={() => {
        setSettling(false)
        setNotice(i18n.t('Settlement recorded.'))
        refresh()
      }} />}
      {leaving.state === 'blocked' && !empty && !held.includes('saving') && <dialog ref={showOnTop} aria-labelledby={question}
        // Removing the dialog closes it too, and React can open it again at once. Only Escape leaves it closed on the page.
        onClose={({ currentTarget }) => { if (currentTarget.isConnected && !currentTarget.open) leaving.reset() }}
        className="m-auto max-w-[min(24rem,92vw)] max-h-[95dvh] overflow-y-auto rounded-lg bg-surface-raised p-[min(1.5rem,6vw)] text-ink backdrop:bg-black/50">
        <p id={question} className="mb-6 text-sm">{i18n.t('Leave this page? You will lose your unsaved changes.')}</p>
        <div className="flex flex-wrap justify-end gap-3 [&_button]:min-h-11 [&_button]:min-w-11">
          <Button variant="ghost" onClick={leaving.reset}>{i18n.t('Cancel')}</Button>
          <Button onClick={leaving.proceed}>{i18n.t('Confirm')}</Button>
        </div>
      </dialog>}
    </DraftReport>
  )
}

export default AdminOrders
