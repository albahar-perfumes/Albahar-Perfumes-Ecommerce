import { useState } from 'react'
import { getAdminOrders, updateOrderStatus, markOrderPaid, createDraftOrder, getDraftOptions, getAdminProductVariants, dispatchDelivery, cancelDeliveryApi, retryDeliveryApi } from '../../lib/api'
import { useLocale } from '../../contexts/LocaleContext'
import { useLingui } from '@lingui/react'
import { ORDER_STATUSES } from '../../lib/config'
import type { OrderStatus } from '../../lib/config'
import { formatKWD } from '../../lib/pricing'
import { Seo } from '../../components/Seo'
import { Button } from '../../components/Button'
import { Input } from '../../components/Input'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { PageState } from '../../components/PageState'
import { OrderCard } from './OrderCard'
import type { AdminUser, AdminVariant, Product } from '../../lib/types'
import { i18n } from '@lingui/core'
import { useAdminPage } from '../../hooks/useAdminFetch'
import { AdminPagination } from '../../components/AdminPagination'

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
  const [filter, setFilter] = useState('all')
  const { data: orders, loading, error, reload: load, pagination } = useAdminPage(
    (page, signal) => getAdminOrders(page, signal, filter), i18n.t('Failed to load orders'), filter
  )
  const [showDraft, setShowDraft] = useState(false)
  const [users, setUsers] = useState<AdminUser[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [draftUser, setDraftUser] = useState('')
  const [draftTerms, setDraftTerms] = useState('')
  const [draftItems, setDraftItems] = useState<Array<{ product_id: string; variant_id: string; quantity: string }>>([{ product_id: '', variant_id: '', quantity: '1' }])
  const [variantOptions, setVariantOptions] = useState<Record<number, AdminVariant[]>>({})
  const [draftNotes, setDraftNotes] = useState('')
  const [draftError, setDraftError] = useState('')
  const [confirmCancelId, setConfirmCancelId] = useState<number | null>(null)
  const [confirmMarkPaidId, setConfirmMarkPaidId] = useState<number | null>(null)
  const [dispatching, setDispatching] = useState<number | null>(null)
  const [branches, setBranches] = useState<Record<number, string>>({})
  const [cancellingDelivery, setCancellingDelivery] = useState<number | null>(null)
  const [retryingDelivery, setRetryingDelivery] = useState<number | null>(null)
  const [dispatchError, setDispatchError] = useState<Record<number, string>>({})
  const [advanceError, setAdvanceError] = useState('')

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
    getDraftOptions().then(options => {
      setUsers(options.users)
      setProducts(options.products)
    }).catch(() => setDraftError(i18n.t('Failed to load data')))
  }

  function addDraftItem() {
    setDraftItems([...draftItems, { product_id: '', variant_id: '', quantity: '1' }])
  }

  // Draft items can target a specific size. Products with a size ladder must
  // be consumed through a size — there is no "whole product" option — so the
  // first size is selected as soon as the ladder arrives.
  function selectDraftProduct(idx: number, productId: string) {
    const next = [...draftItems]
    const firstVariant = variantOptions[Number(productId)]?.[0]
    next[idx] = { ...next[idx], product_id: productId, variant_id: firstVariant ? String(firstVariant.id) : '' }
    setDraftItems(next)
    const id = Number(productId)
    if (id && !variantOptions[id]) {
      getAdminProductVariants(id).then((vs) => {
        setVariantOptions((p) => ({ ...p, [id]: vs }))
        if (vs.length > 0) {
          setDraftItems((items) => items.map((it, i) => (i === idx && it.product_id === productId ? { ...it, variant_id: String(vs[0].id) } : it)))
        }
      }).catch(() => {})
    }
  }

  function handleDraftSubmit() {
    if (!draftUser) { setDraftError(i18n.t('Select a wholesale customer')); return }
    const items = draftItems.map((i) => ({
      product_id: Number(i.product_id),
      variant_id: i.variant_id ? Number(i.variant_id) : undefined,
      quantity: Number(i.quantity),
    }))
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
      setDraftItems([{ product_id: '', variant_id: '', quantity: '1' }])
      setDraftNotes('')
      load()
    }).catch((e) => setDraftError(e instanceof Error ? e.message : (i18n.t('Failed to create order'))))
  }

  function handleMarkPaid(orderId: number) {
    setConfirmMarkPaidId(orderId)
  }

  function handleDispatch(orderId: number, branchKey?: string) {
    setDispatching(orderId)
    setDispatchError((p) => { const n = { ...p }; delete n[orderId]; return n })
    dispatchDelivery(orderId, branchKey).then(() => {
      setDispatching(null)
      setBranches(previous => {
        const next = { ...previous }
        delete next[orderId]
        return next
      })
      load()
    }).catch((e) => {
      setDispatchError((p) => ({ ...p, [orderId]: e instanceof Error ? e.message : i18n.t('Dispatch failed') }))
      setDispatching(null)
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
      load()
    })
  }

  return (
    <div>
      <Seo title={i18n.t('Manage Orders')} />
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-semibold">{i18n.t('Orders')}</h1>
        <div className="flex gap-2">
          {['all', ...ORDER_STATUSES].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => { pagination.setPage(1); setFilter(s) }}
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

      {advanceError && <p className="text-sm text-destructive mb-4">{advanceError}</p>}

      <PageState loading={loading} error={error}>
      {showDraft && (
        <div className="p-4 mb-6 rounded-md border border-border space-y-3">
          <h3 className="font-semibold">{i18n.t('Create Wholesale Order')}</h3>
          <select value={draftUser} onChange={(e) => setDraftUser(e.target.value)} className="px-3 py-2 rounded-lg border border-neutral-border bg-surface-raised text-sm w-full">
            <option value="">{i18n.t('Select wholesale customer...')}</option>
            {users.map((u) => <option key={u.id} value={u.id}>{u.name_en} ({u.email})</option>)}
          </select>
          <select value={draftTerms} onChange={(e) => setDraftTerms(e.target.value)} className="px-3 py-2 rounded-lg border border-neutral-border bg-surface-raised text-sm w-full">
            <option value="">{i18n.t('Payment terms (optional)')}</option>
            <option value="net30">{i18n.t('Net 30')}</option>
            <option value="net60">{i18n.t('Net 60')}</option>
          </select>
          <div className="space-y-2">
            {draftItems.map((item, idx) => (
              <div key={idx} className="space-y-2">
                <div className="flex gap-2">
                  <select value={item.product_id} onChange={(e) => selectDraftProduct(idx, e.target.value)} className="px-3 py-2 rounded-lg border border-neutral-border bg-surface-raised text-sm flex-1">
                    <option value="">{i18n.t('Select product...')}</option>
                    {products.map((p) => <option key={p.id} value={p.id}>{p.name_en} {p.wholesale_price != null ? `(${formatKWD(p.wholesale_price)})` : ''}</option>)}
                  </select>
                  <Input type="number" value={item.quantity} onChange={(e) => {
                    const next = [...draftItems]
                    next[idx] = { ...next[idx], quantity: e.target.value }
                    setDraftItems(next)
                  }} placeholder={i18n.t('Qty')} className="w-20" />
                </div>
                {item.product_id && (variantOptions[Number(item.product_id)]?.length ?? 0) > 0 && (
                  <select value={item.variant_id} onChange={(e) => {
                    const next = [...draftItems]
                    next[idx] = { ...next[idx], variant_id: e.target.value }
                    setDraftItems(next)
                  }} className="px-3 py-2 rounded-lg border border-neutral-border bg-surface-raised text-sm flex-1">
                    {variantOptions[Number(item.product_id)].map((v) => (
                      <option key={v.id} value={v.id}>{locale === 'ar' ? v.name_ar : v.name_en}</option>
                    ))}
                  </select>
                )}
              </div>
            ))}
            <Button onClick={addDraftItem} variant="ghost">+ {i18n.t('Add item')}</Button>
          </div>
          <Input type="text" value={draftNotes} onChange={(e) => setDraftNotes(e.target.value)} placeholder={i18n.t('Notes (optional)')} />
          {draftError && <p className="text-sm text-destructive">{draftError}</p>}
          <Button onClick={handleDraftSubmit}>{i18n.t('Create Order')}</Button>
        </div>
      )}
      <div className="space-y-3">
        {(orders || []).map((order) => (
          <OrderCard
            key={order.id}
            order={order}
            locale={locale}
            actions={{
              onAdvance: advanceStatus,
              onCancel: cancelOrder,
              onMarkPaid: handleMarkPaid,
              onDispatch: handleDispatch,
              onCancelDelivery: handleCancelDelivery,
              onRetryDelivery: handleRetryDelivery,
            }}
            statusLabel={statusLabel}
            nextOrderStatus={nextOrderStatus}
            branchDisplayName={branchDisplayName}
            branch={branches[order.id] ?? order.delivery_branch ?? ''}
            setBranch={key => setBranches(previous => ({ ...previous, [order.id]: key }))}
            dispatchLoading={dispatching}
            cancellingDelivery={cancellingDelivery}
            retryingDelivery={retryingDelivery}
            dispatchError={dispatchError}
          />
        ))}

      {(orders || []).length === 0 && (
          <p className="text-center py-12 text-ink-dim">{i18n.t('No orders found')}</p>
        )}
      </div>
      </PageState>
      <AdminPagination {...pagination} />
      {confirmCancelId != null && (
        <ConfirmDialog
          message={i18n.t('Cancel this order?')}
          onConfirm={() => {
            updateOrderStatus(confirmCancelId, 'cancelled').then(load).catch(e => setAdvanceError(e.message))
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

export default AdminOrders
