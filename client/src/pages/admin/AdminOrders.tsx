import { useEffect, useState, useCallback } from 'react'
import { getAdminOrders, updateOrderStatus, markOrderPaid, createDraftOrder, getAdminUsers, getAdminProducts, dispatchDelivery, cancelDeliveryApi, retryDeliveryApi, setDeliveryBranch } from '../../lib/api'
import { useLocale } from '../../contexts/LocaleContext'
import { useLingui } from '@lingui/react'
import { STATUS_COLORS, ORDER_STATUSES } from '../../lib/config'
import type { OrderStatus } from '../../lib/config'
import { formatKWD } from '../../lib/pricing'
import { Seo } from '../../components/Seo'
import { Button } from '../../components/Button'
import { Input } from '../../components/Input'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import type { AdminOrder, AdminUser, Product } from '../../lib/types'
import { i18n } from '@lingui/core'

function statusLabel(s: string): string {
  switch (s) {
    case 'all': return i18n.t('All')
    case 'pending': return i18n.t('Pending')
    case 'confirmed': return i18n.t('Confirmed')
    case 'processing': return i18n.t('Processing')
    case 'shipped': return i18n.t('Shipped')
    case 'delivered': return i18n.t('Delivered')
    case 'cancelled': return i18n.t('Cancelled')
    default: return s
  }
}

export function AdminOrders() {
  useLingui()
  const { locale } = useLocale()
  const [orders, setOrders] = useState<AdminOrder[]>([])
  const [filter, setFilter] = useState('all')
  const [showDraft, setShowDraft] = useState(false)
  const [users, setUsers] = useState<AdminUser[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [draftUser, setDraftUser] = useState('')
  const [draftTerms, setDraftTerms] = useState('')
  const [draftItems, setDraftItems] = useState<Array<{ product_id: string; quantity: string }>>([{ product_id: '', quantity: '1' }])
  const [draftNotes, setDraftNotes] = useState('')
  const [draftError, setDraftError] = useState('')
  const [confirmCancelId, setConfirmCancelId] = useState<number | null>(null)
  const [confirmMarkPaidId, setConfirmMarkPaidId] = useState<number | null>(null)
  const [selectedBranches, setSelectedBranches] = useState<Record<number, string>>({})
  const [changingBranch, setChangingBranch] = useState<Record<number, boolean>>({})
  const [savingBranch, setSavingBranch] = useState<number | null>(null)
  const [dispatching, setDispatching] = useState<number | null>(null)
  const [cancellingDelivery, setCancellingDelivery] = useState<number | null>(null)
  const [retryingDelivery, setRetryingDelivery] = useState<number | null>(null)
  const [dispatchError, setDispatchError] = useState<Record<number, string>>({})
  const [advanceError, setAdvanceError] = useState('')

  const load = useCallback(() => {
    getAdminOrders(filter).then(setOrders).catch((e) => {
      if (e?.name === 'AbortError') return
      console.error(e)
    })
  }, [filter])

  useEffect(() => { load() }, [load])

  function advanceStatus(orderId: number, current: string) {
    const idx = ORDER_STATUSES.indexOf(current as OrderStatus)
    if (idx < 0 || idx >= ORDER_STATUSES.length - 1) return
    updateOrderStatus(orderId, ORDER_STATUSES[idx + 1]).then(load).catch((e) => setAdvanceError(e instanceof Error ? e.message : i18n.t('Update failed')))
  }

  function nextOrderStatus(current: string): string | null {
    const idx = ORDER_STATUSES.indexOf(current as OrderStatus)
    if (idx < 0 || idx >= ORDER_STATUSES.length - 1) return null
    return ORDER_STATUSES[idx + 1]
  }

  function cancelOrder(orderId: number) {
    setConfirmCancelId(orderId)
  }

  function openDraftForm() {
    setShowDraft(true)
    getAdminUsers().then((u) => setUsers(u.filter((x) => x.is_wholesale))).catch(console.error)
    getAdminProducts().then(setProducts).catch(console.error)
  }

  function addDraftItem() {
    setDraftItems([...draftItems, { product_id: '', quantity: '1' }])
  }

  function handleDraftSubmit() {
    if (!draftUser) { setDraftError(i18n.t('Select a wholesale customer')); return }
    const items = draftItems.map((i) => ({ product_id: Number(i.product_id), quantity: Number(i.quantity) }))
    if (items.some((i) => !i.product_id || !i.quantity)) {
      setDraftError(i18n.t('Fill all products and quantities'))
      return
    }
    setDraftError('')
    createDraftOrder({
      user_id: Number(draftUser),
      items,
      payment_terms: draftTerms || undefined,
      notes: draftNotes || undefined,
    }).then(() => {
      setShowDraft(false)
      setDraftUser('')
      setDraftTerms('')
      setDraftItems([{ product_id: '', quantity: '1' }])
      setDraftNotes('')
      load()
    }).catch((e) => setDraftError(e instanceof Error ? e.message : (i18n.t('Failed to create order'))))
  }

  function handleMarkPaid(orderId: number) {
    setConfirmMarkPaidId(orderId)
  }

  function handleDispatch(orderId: number) {
    setDispatching(orderId)
    setDispatchError((p) => { const n = { ...p }; delete n[orderId]; return n })
    dispatchDelivery(orderId).then(() => {
      setDispatching(null)
      setSelectedBranches((p) => { const n = { ...p }; delete n[orderId]; return n })
      load()
    }).catch((e) => {
      setDispatchError((p) => ({ ...p, [orderId]: e instanceof Error ? e.message : i18n.t('Dispatch failed') }))
      setDispatching(null)
    })
  }

  function handleSetBranch(orderId: number) {
    const branchKey = selectedBranches[orderId]
    if (!branchKey) {
      setDispatchError((p) => ({ ...p, [orderId]: i18n.t('Select a branch') }))
      return
    }
    setSavingBranch(orderId)
    setDispatchError((p) => { const n = { ...p }; delete n[orderId]; return n })
    setDeliveryBranch(orderId, branchKey).then(() => {
      setSavingBranch(null)
      setSelectedBranches((p) => { const n = { ...p }; delete n[orderId]; return n })
      load()
    }).catch((e) => {
      setDispatchError((p) => ({ ...p, [orderId]: e instanceof Error ? e.message : i18n.t('Failed to set branch') }))
      setSavingBranch(null)
    })
  }

  function handleChangeBranch(orderId: number) {
    setChangingBranch((p) => ({ ...p, [orderId]: true }))
  }

  function handleCancelChangeBranch(orderId: number) {
    setChangingBranch((p) => { const n = { ...p }; delete n[orderId]; return n })
    setSelectedBranches((p) => { const n = { ...p }; delete n[orderId]; return n })
  }

  function branchDisplayName(key: string): string {
    switch (key) {
      case 'fahad': return i18n.t('Fahad Al Ahmad')
      case 'qurain': return i18n.t('Qurain')
      case 'bneid': return i18n.t('Bneid Al Qar')
      default: return key
    }
  }

  function hoursSince(dateStr: string): number {
    const created = new Date(dateStr + 'Z')
    return Math.max(0, (Date.now() - created.getTime()) / 3600000)
  }

  function handleCancelDelivery(orderId: number) {
    setCancellingDelivery(orderId)
    setDispatchError((p) => { const n = { ...p }; delete n[orderId]; return n })
    cancelDeliveryApi(orderId, 'Cancelled by admin').then(() => {
      setCancellingDelivery(null)
      load()
    }).catch((e) => {
      setDispatchError((p) => ({ ...p, [orderId]: e instanceof Error ? e.message : i18n.t('Cancel Delivery') }))
      setCancellingDelivery(null)
    })
  }

  function handleRetryDelivery(orderId: number) {
    setRetryingDelivery(orderId)
    setDispatchError((p) => { const n = { ...p }; delete n[orderId]; return n })
    retryDeliveryApi(orderId).then(() => {
      setRetryingDelivery(null)
      load()
    }).catch((e) => {
      setDispatchError((p) => ({ ...p, [orderId]: e instanceof Error ? e.message : i18n.t('Retry Delivery') }))
      setRetryingDelivery(null)
    })
  }

  return (
    <div>
      <Seo title={i18n.t('Manage Orders')} />
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">{i18n.t('Orders')}</h1>
        <div className="flex gap-2">
          {['all', ...ORDER_STATUSES].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setFilter(s)}
              className={`px-3 py-1 text-sm rounded-full ${
                filter === s ? 'bg-primary-dim/30 text-primary font-semibold' : 'hover:bg-surface'
              }`}
            >
              {statusLabel(s)}
            </button>
          ))}
          <Button onClick={showDraft ? () => setShowDraft(false) : openDraftForm} variant="secondary">
            {showDraft ? (i18n.t('Cancel')) : (i18n.t('Wholesale Order'))}
          </Button>
        </div>
      </div>

      {showDraft && (
        <div className="p-4 mb-6 rounded-md border border-border space-y-3">
          <h3 className="font-bold">{i18n.t('Create Wholesale Order')}</h3>
          <select value={draftUser} onChange={(e) => setDraftUser(e.target.value)} className="px-3 py-2 rounded-lg border border-gray-200 bg-white dark:bg-surface-raised text-sm w-full">
            <option value="">{i18n.t('Select wholesale customer...')}</option>
            {users.map((u) => <option key={u.id} value={u.id}>{u.name_en} ({u.email})</option>)}
          </select>
          <select value={draftTerms} onChange={(e) => setDraftTerms(e.target.value)} className="px-3 py-2 rounded-lg border border-gray-200 bg-white dark:bg-surface-raised text-sm w-full">
            <option value="">{i18n.t('Payment terms (optional)')}</option>
            <option value="net30">{i18n.t('Net 30')}</option>
            <option value="net60">{i18n.t('Net 60')}</option>
          </select>
          <div className="space-y-2">
            {draftItems.map((item, idx) => (
              <div key={idx} className="flex gap-2">
                <select value={item.product_id} onChange={(e) => {
                  const next = [...draftItems]
                  next[idx] = { ...next[idx], product_id: e.target.value }
                  setDraftItems(next)
                }} className="px-3 py-2 rounded-lg border border-gray-200 bg-white dark:bg-surface-raised text-sm flex-1">
                  <option value="">{i18n.t('Select product...')}</option>
                  {products.map((p) => <option key={p.id} value={p.id}>{p.name_en} {p.wholesale_price != null ? `(${formatKWD(p.wholesale_price)})` : ''}</option>)}
                </select>
                <Input type="number" value={item.quantity} onChange={(e) => {
                  const next = [...draftItems]
                  next[idx] = { ...next[idx], quantity: e.target.value }
                  setDraftItems(next)
                }} placeholder={i18n.t('Qty')} className="w-20" />
              </div>
            ))}
            <Button onClick={addDraftItem} variant="ghost">+ {i18n.t('Add item')}</Button>
          </div>
          <Input type="text" value={draftNotes} onChange={(e) => setDraftNotes(e.target.value)} placeholder={i18n.t('Notes (optional)')} />
          {draftError && <p className="text-sm text-red-500">{draftError}</p>}
          <Button onClick={handleDraftSubmit}>{i18n.t('Create Order')}</Button>
        </div>
      )}

      {advanceError && <p className="text-sm text-destructive mb-4">{advanceError}</p>}

      <div className="space-y-3">
        {orders.map((order) => (
          <div key={order.id} className="p-4 rounded-md border border-border">
            <div className="flex items-start justify-between">
              <div>
                <div className="flex items-center gap-3 mb-1">
                  <span className="font-mono text-sm text-ink-dim">#{order.id}</span>
                  <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_COLORS[order.status] || ''}`}>
                    {statusLabel(order.status)}
                  </span>
                  <span className="text-sm font-semibold">{formatKWD(order.total)}</span>
                </div>
                <p className="text-sm">{locale === 'ar' ? order.user_name_ar : order.user_name_en} — {order.user_email}</p>
                <p className="text-xs text-ink-dim">{order.created_at}</p>
                {order.payment_terms && (
                  <p className="text-xs mt-1">
                    <span className="text-ink-dim">{order.payment_terms.toUpperCase()}</span>
                    {' — '}
                    <span className={order.payment_status === 'paid' ? 'text-green-600' : 'text-orange-500'}>
                      {order.payment_status === 'paid' ? (i18n.t('Paid')) : (i18n.t('Unpaid'))}
                    </span>
                  </p>
                )}
              </div>
              <div className="flex gap-2">
                {order.status === 'pending' && (
                  <Button onClick={() => advanceStatus(order.id, order.status)} variant="ghost">
                    {i18n.t('Confirm')}
                  </Button>
                )}
                {order.status !== 'pending' && order.status !== 'delivered' && order.status !== 'cancelled' && (
                  <Button onClick={() => advanceStatus(order.id, order.status)} variant="ghost">
                    → {(() => {
                      const next = nextOrderStatus(order.status)
                      if (!next) return null
                      return statusLabel(next)
                    })()}
                  </Button>
                )}
                {order.status !== 'cancelled' && order.status !== 'delivered' && (
                  <Button onClick={() => cancelOrder(order.id)} variant="ghost">{i18n.t('Cancel')}</Button>
                )}
                {order.payment_terms && order.payment_status !== 'paid' && (
                  <Button onClick={() => handleMarkPaid(order.id)} variant="ghost">{i18n.t('Mark Paid')}</Button>
                )}
              </div>
            </div>

            {order.shipping_address && (
              <div className="mt-3 pt-3 border-t border-border">
                <p className="text-xs text-ink-dim mb-1">{i18n.t('Ship to:')}</p>
                <p className="text-xs text-ink-muted">
                    {(() => { const a = typeof order.shipping_address === 'string' ? JSON.parse(order.shipping_address) : order.shipping_address; return `${a.street}, ${a.city}${a.area ? `, ${a.area}` : ''}${a.block ? `, ${i18n.t('Blk')} ${a.block}` : ''}${a.building ? `, ${i18n.t('Bldg')} ${a.building}` : ''}` })()}
                </p>
              </div>
            )}
            {order.items && order.items.length > 0 && (
              <div className="mt-3 pt-3 border-t border-border">
                <p className="text-xs text-ink-dim mb-1">{i18n.t('Items:')}</p>
                {order.items.map((item) => (
                  <div key={item.id} className="text-xs text-ink-muted">
                    {locale === 'ar' ? item.product_name_ar : item.product_name_en} × {item.quantity} @ {formatKWD(item.unit_price)}
                  </div>
                ))}
              </div>
            )}

            {order.status === 'confirmed' && order.upi_status === 'paid' && !order.delivery_id && (
              <div className="mt-3 pt-3 border-t border-border">
                <p className="text-xs text-ink-dim mb-2 font-semibold">{i18n.t('Dispatch Delivery')}</p>
                {(order.delivery_branch && !changingBranch[order.id]) ? (
                  <div className="flex gap-2 items-end flex-wrap">
                    <span className="text-sm">
                      <span className="text-ink-dim">{i18n.t('Pickup')}:</span>{' '}
                      <span className="font-medium">{branchDisplayName(String(order.delivery_branch))}</span>
                    </span>
                    <Button onClick={() => handleChangeBranch(order.id)} variant="ghost">
                      {i18n.t('Change')}
                    </Button>
                    <Button onClick={() => handleDispatch(order.id)} disabled={dispatching === order.id}>
                      {dispatching === order.id ? (i18n.t('Dispatching...')) : (i18n.t('Dispatch'))}
                    </Button>
                  </div>
                ) : (
                  <>
                    <div className="flex gap-2 items-end">
                      <select
                        value={selectedBranches[order.id] || ''}
                        onChange={(e) => setSelectedBranches((p) => ({ ...p, [order.id]: e.target.value }))}
                        className="px-3 py-2 rounded-lg border border-gray-200 bg-white dark:bg-surface-raised text-sm"
                      >
                        <option value="">{i18n.t('Select pickup branch...')}</option>
                        <option value="fahad">{i18n.t('Fahad Al Ahmad')}</option>
                        <option value="qurain">{i18n.t('Qurain')}</option>
                        <option value="bneid">{i18n.t('Bneid Al Qar')}</option>
                      </select>
                      {changingBranch[order.id] ? (
                        <>
                          <Button onClick={() => handleSetBranch(order.id)} disabled={savingBranch === order.id}>
                            {savingBranch === order.id ? (i18n.t('Saving...')) : (i18n.t('Save'))}
                          </Button>
                          <Button onClick={() => handleCancelChangeBranch(order.id)} variant="ghost">
                            {i18n.t('Cancel')}
                          </Button>
                        </>
                      ) : (
                        <Button onClick={() => handleSetBranch(order.id)} disabled={savingBranch === order.id}>
                          {savingBranch === order.id ? (i18n.t('Saving...')) : (i18n.t('Set Branch'))}
                        </Button>
                      )}
                    </div>
                    {(() => {
                      const h = hoursSince(String(order.created_at))
                      if (h < 24) {
                        const remaining = Math.ceil(24 - h)
                        if (remaining <= 24) {
                          return <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">{i18n.t('If no branch is selected, it defaults to Qurain in {hours}h', { hours: remaining })}</p>
                        }
                      }
                      return null
                    })()}
                  </>
                )}
                {dispatchError[order.id] && <p className="text-xs text-destructive mt-1">{dispatchError[order.id]}</p>}
              </div>
            )}

            {order.delivery_id && (
              <div className="mt-3 pt-3 border-t border-border">
                <p className="text-xs text-ink-dim mb-2 font-semibold">{i18n.t('Delivery')}</p>
                <div className="text-xs text-ink-muted space-y-1">
                  <p><span className="text-ink-dim">{i18n.t('Status')}:</span> {' '}
                    <span className={`px-1.5 py-0.5 rounded-full text-xs font-medium ${
                      order.delivery_status === 'completed' ? 'bg-green-100 text-green-800' :
                      order.delivery_status === 'failed' || order.delivery_status === 'canceled' ? 'bg-red-100 text-red-800' :
                      order.delivery_status === 'en_route' ? 'bg-blue-100 text-blue-800' :
                      'bg-yellow-100 text-yellow-800'
                    }`}>
                      {order.delivery_status || i18n.t('Unknown')}
                    </span>
                  </p>
                  <p><span className="text-ink-dim">{i18n.t('Branch')}:</span> {order.delivery_branch || '—'}</p>
                  {order.delivery_fee != null && (
                    <p><span className="text-ink-dim">{i18n.t('Fee')}:</span> {formatKWD(order.delivery_fee)}</p>
                  )}
                  {order.delivery_tracking_url && (
                    <p>
                      <span className="text-ink-dim">{i18n.t('Tracking')}:</span>{' '}
                      <a href={order.delivery_tracking_url} target="_blank" rel="noreferrer" className="text-primary underline break-all">
                        {order.delivery_tracking_url}
                      </a>
                    </p>
                  )}
                  {(order.delivery_status === 'pending' || order.delivery_status === 'accepted') && (
                    <Button onClick={() => handleCancelDelivery(order.id)} variant="ghost" disabled={cancellingDelivery === order.id}>
                      {cancellingDelivery === order.id ? (i18n.t('Cancelling...')) : (i18n.t('Cancel Delivery'))}
                    </Button>
                  )}
                  {order.delivery_status === 'failed' && (
                    <Button onClick={() => handleRetryDelivery(order.id)} variant="ghost" disabled={retryingDelivery === order.id}>
                      {retryingDelivery === order.id ? (i18n.t('Retrying...')) : (i18n.t('Retry Delivery'))}
                    </Button>
                  )}
                  {dispatchError[order.id] && <p className="text-xs text-destructive mt-1">{dispatchError[order.id]}</p>}
                </div>
              </div>
            )}
          </div>
        ))}

        {orders.length === 0 && (
          <p className="text-center py-12 text-ink-dim">{i18n.t('No orders found')}</p>
        )}
      </div>
      {confirmCancelId != null && (
        <ConfirmDialog
          message={i18n.t('Cancel this order?')}
          onConfirm={() => {
            updateOrderStatus(confirmCancelId, 'cancelled').then(load).catch(console.error)
            setConfirmCancelId(null)
          }}
          onCancel={() => setConfirmCancelId(null)}
        />
      )}
      {confirmMarkPaidId != null && (
        <ConfirmDialog
          message={i18n.t('Mark this order as paid?')}
          onConfirm={() => {
            markOrderPaid(confirmMarkPaidId).then(load).catch(console.error)
            setConfirmMarkPaidId(null)
          }}
          onCancel={() => setConfirmMarkPaidId(null)}
        />
      )}
    </div>
  )
}
