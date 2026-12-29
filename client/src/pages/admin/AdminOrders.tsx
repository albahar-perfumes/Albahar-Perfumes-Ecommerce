import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useLingui } from '@lingui/react'
import { Link, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom'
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

const notifiedOrder = (path: string) => linkedOrder(new URL(path, location.origin).searchParams.get('order'))

/**
 * Today and the customer screens link to the orders they are about. Following a link starts the screen again.
 * A notification names one order, which opens even when the list does not include it. On this screen it opens without starting again.
 */
export function AdminOrders() {
  const [params] = useSearchParams()
  // Orders replaces its own address when staff leave a linked list, and when a notification's order opens or closes. Every other change comes from a link or the browser's Back and Forward.
  const own = useNavigationType() === 'REPLACE'
  const view = params.get('view') === 'settlement' ? 'settlement' : 'queue', q = params.get('q')?.trim() ?? ''
  const order = linkedOrder(params.get('order'))
  const [waiting, setWaiting] = useState<string>()
  const [arrival, setArrival] = useState({ view, q, order, visit: 0 })
  if (arrival.view !== view || arrival.q !== q || arrival.order !== order) setArrival({ view, q, order, visit: arrival.visit + (own ? 0 : 1) })
  return <Orders key={arrival.visit} linked={{ view, q }} order={order} again={arrival.visit > 0} waiting={waiting} setWaiting={setWaiting} />
}

interface OrdersProps {
  linked: Linked
  order?: number
  again: boolean
  /** The address of the last notification that staff tapped but have not opened. */
  waiting?: string
  setWaiting: (path?: string) => void
}

function Orders({ linked, order: linkedId, again, waiting, setWaiting }: OrdersProps) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { user } = useAuth()
  const wide = useWideScreen()
  const can = (permission: Permission) => hasPermission(user, permission)
  const canView = can('view_orders')
  const canSettle = canView && can('mark_settlements_received')
  const [filters, setFilters] = useState<OrderFilters>({ ...linked, status: 'all', payment_method: 'all', payment_status: 'all', settlement_status: 'all' })
  const [search, setSearch] = useState(linked.q)
  const [notice, setNotice] = useState('')
  const [settling, setSettling] = useState(false)
  const [creating, setCreating] = useState(false)
  // Whether a notification's order is loading. The list stays on the screen meanwhile.
  const [opening, setOpening] = useState(false)
  const [open, setOpen] = useState<{ order: AdminOrder; form?: OrderForm }>()
  const openId = useRef(linkedId)
  // The order a notification named, until it opens.
  const arriving = useRef(linkedId)
  // The owner can take a permission away while this screen is open.
  if (open && !canView) setOpen(undefined)
  if (settling && !canSettle) setSettling(false)
  if (creating && !can('create_manual_orders')) setCreating(false)
  const changes = useOrderChanges()
  const navigate = useNavigate()
  // The address names the order of a notification, so a reload or a login returns to it. A closed or refused order must not stay there.
  function link(id?: number) {
    // Reads the browser's address, because the list request can call this long after the render that started it.
    const next = new URLSearchParams(location.search)
    if (id === undefined && !next.has('order')) return
    if (id === undefined) next.delete('order')
    else next.set('order', String(id))
    void navigate({ search: next.toString() }, { replace: true, preventScrollReset: true })
  }

  async function readOrders(page: number, signal: AbortSignal) {
    if (!canView) {
      openId.current = undefined
      arriving.current = undefined
      link()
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
        // Staff can open something else while this order loads. Then only the list matters.
        if (id === openId.current) {
          if (id !== arriving.current || !(error instanceof HttpError) || error.status !== 404) throw error
          // A notification can name an order that no longer exists. The list still loads.
          openId.current = arriving.current = undefined
          if (!signal.aborted) {
            setNotice(i18n.t('Order {number} was not found.', { number: id }))
            link()
          }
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
  }
  const { data: orders, response, loading, error, reload, refresh, refreshFailed, pagination } = useAdminPage(
    (page, signal) => readOrders(page, signal).finally(() => { if (!signal.aborted) setOpening(false) }),
    i18n.t('Failed to load orders'), JSON.stringify({ canView, filters })
  )
  useEffect(() => { changes.refresh.current = refresh }, [changes.refresh, refresh])

  const covered = !!open || settling || creating
  function openNotification(path: string) {
    setWaiting(undefined)
    const id = notifiedOrder(path)
    if (id === undefined) return void navigate(path)
    if (!canView) return
    setNotice('')
    setOpening(true)
    openId.current = arriving.current = id
    link(id)
    if (response && !error) refresh()
    else reload()
  }
  useEffect(() => {
    // A tapped notification never interrupts an open sheet and never leaves this screen by itself. It waits for staff.
    const receive = (event: Event) => {
      const path = (event as CustomEvent<string>).detail
      event.preventDefault()
      if (covered || notifiedOrder(path) === undefined) setWaiting(path)
      else openNotification(path)
    }
    window.addEventListener('notification-opened', receive)
    return () => window.removeEventListener('notification-opened', receive)
  })
  /** Call before a sheet opens. A notification's order that is still loading then waits, unless a newer one does. */
  function cover(id?: number) {
    if (arriving.current !== undefined && arriving.current !== id && !waiting) setWaiting(`/admin/orders?order=${arriving.current}`)
    if (id === undefined || id !== openId.current) link()
    openId.current = id
    arriving.current = undefined
    setOpening(false)
  }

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
    cover(order.id)
    setNotice('')
    if (changes.results[order.id]?.failed) changes.clear(order.id)
    setOpen({ order, form })
  }
  function close() {
    openId.current = arriving.current = undefined
    link()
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

  // Results of orders that are not in this list. The text of a failure does not name its order.
  const unlisted = Object.entries(changes.results).filter(([id]) => Number(id) !== open?.order.id && !orders.some(o => o.id === Number(id)))
  const removed = unlisted.flatMap(([, result]) => result?.read && !result.failed ? [result.text] : []).join(' ')
  const failure = unlisted.flatMap(([id, result]) => result?.failed ? [i18n.t('Order {id}: {message}', { id, message: result.text })] : []).join(' ')
  const message = [notice, removed].filter(Boolean).join(' ')
  const messageText = useRef<HTMLParagraphElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const failureText = useRef<HTMLParagraphElement>(null)
  const waitingButton = useRef<HTMLButtonElement>(null)
  const wasCovered = useRef(again)
  useEffect(() => {
    // The sheet told staff to close it for the notification. The button stays in view, so the list does not scroll.
    if (!covered && wasCovered.current && waiting) {
      // After Escape, WebKit ignores focus on this new button until the page is measured.
      waitingButton.current?.getBoundingClientRect()
      waitingButton.current?.focus({ preventScroll: true })
    }
    // The control staff used can leave with its order. Without this, keyboard focus would start again at the top of the page.
    else if (!covered && document.activeElement === document.body) {
      if (failure) focusInView(failureText.current)
      else if (message) focusInView(messageText.current)
      else if (wasCovered.current) focusInView(heading.current)
    }
    wasCovered.current = covered
  }, [covered, message, failure, waiting])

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
          <Button variant="ghost" className="min-h-11 text-sm font-semibold text-primary-text underline underline-offset-4" onClick={() => { cover(); setNotice(''); setSettling(true) }}>{i18n.t('Record several')}</Button>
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
    <>
      <Seo title={i18n.t('Manage Orders')} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-3">
        <h1 ref={heading} tabIndex={-1} className="flex-1 text-3xl font-display font-semibold outline-none">{i18n.t('Orders')}</h1>
        {can('create_manual_orders') && <ManualOrder shown={creating} setShown={shown => { if (shown) cover(); setCreating(shown) }} waiting={!!waiting}
          locale={locale} canSetWholesale={can('edit_wholesale_prices')} refresh={refresh} onSaved={text => { setNotice(text); refresh() }} />}
      </div>
      <div role="status" className="admin-waiting md:w-fit">
        {opening && !loading ? <p className="grid place-items-center min-h-12 px-4 mb-3 border border-border bg-surface-raised font-semibold">{i18n.t('Loading...')}</p>
          : waiting && !covered && <button ref={waitingButton} type="button" className="admin-button admin-go w-full mb-3" onClick={() => {
          // This button goes away. If the order cannot load, keyboard focus must stay on this screen.
          heading.current?.focus({ preventScroll: true })
          openNotification(waiting)
        }}>{i18n.t('Open notification')}</button>}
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
            <button type="button" className="admin-link" onClick={() => { cover(); setNotice(''); setSettling(true) }}>{i18n.t('Record several')}</button>
          )}
        </div>}
      </>}

      <p ref={messageText} role="status" tabIndex={-1} className="text-sm font-semibold py-1 empty:sr-only outline-none">{message}</p>
      {failure && <p ref={failureText} role="alert" tabIndex={-1} className="text-sm font-semibold py-1 text-destructive outline-none">{failure}</p>}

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
        busy={changes.busy.includes(open.order.id)} result={changes.results[open.order.id]} outdated={refreshFailed || !!error} waiting={!!waiting}
        closeForm={() => closeForm(open)} act={step => act(open.order, step)}
        refresh={error ? reload : refresh} onClose={close} />}
      {settling && <SettlementSheet locale={locale} waiting={!!waiting} onClose={() => { setSettling(false); refresh() }} onRecorded={() => {
        setSettling(false)
        setNotice(i18n.t('Settlement recorded.'))
        refresh()
      }} />}
    </>
  )
}

export default AdminOrders
