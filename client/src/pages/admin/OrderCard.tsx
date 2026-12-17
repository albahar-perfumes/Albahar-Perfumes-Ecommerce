import { Button } from '../../components/Button'
import { formatAddress } from '../../lib/formatAddress'
import { formatKWD } from '../../lib/pricing'
import { STATUS_COLORS } from '../../lib/config'
import type { AdminOrder, OrderItem } from '../../lib/types'
import { i18n } from '@lingui/core'

interface OrderActions {
  onAdvance: (id: number, status: string) => void
  onCancel: (id: number) => void
  onMarkPaid: (id: number) => void
  onDispatch: (id: number, branchKey?: string) => void
  onCancelDelivery: (id: number) => void
  onRetryDelivery: (id: number) => void
}

interface OrderCardProps {
  order: AdminOrder
  locale: string
  actions: OrderActions
  statusLabel: (s: string) => string
  nextOrderStatus: (s: string) => string | null
  branchDisplayName: (k: string) => string
  branch: string
  setBranch: (branch: string) => void
  dispatchLoading: number | null
  cancellingDelivery: number | null
  retryingDelivery: number | null
  dispatchError: Record<number, string>
}

export function OrderCard({
  order, locale, actions, statusLabel, nextOrderStatus, branchDisplayName, branch, setBranch,
  dispatchLoading, cancellingDelivery, retryingDelivery, dispatchError,
}: OrderCardProps) {
  return (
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
          <p className="text-xs text-ink-dim">{new Date(order.created_at + 'Z').toLocaleString(locale === 'ar' ? 'ar-KW' : 'en-KW', { timeZone: 'Asia/Kuwait' })}</p>
          {order.upi_status === 'paid' && ['cancelled', 'expired', 'pending'].includes(order.status) && (
            <p className="text-warning text-sm">{i18n.t('Payment received. Review this order for a refund.')}</p>
          )}
          {order.payment_terms && (
            <p className="text-xs mt-1">
              <span className="text-ink-dim">{order.payment_terms.toUpperCase()}</span>
              {' — '}
              <span className={order.payment_status === 'paid' ? 'text-success' : 'text-warning'}>
                {order.payment_status === 'paid' ? (i18n.t('Paid')) : (i18n.t('Unpaid'))}
              </span>
            </p>
          )}
        </div>
        <div className="flex gap-2">
          {order.status === 'pending' && !['pending', 'verifying', 'paid'].includes(order.upi_status ?? '') && (
            <Button onClick={() => actions.onAdvance(order.id, order.status)} variant="ghost">
              {i18n.t('Confirm')}
            </Button>
          )}
          {order.status !== 'pending' && order.status !== 'delivered' && order.status !== 'cancelled' && order.delivery_id !== 'reserving' && (
            <Button onClick={() => actions.onAdvance(order.id, order.status)} variant="ghost">
              → {(() => { const next = nextOrderStatus(order.status); return next ? statusLabel(next) : null })()}
            </Button>
          )}
          {['pending', 'confirmed', 'processing'].includes(order.status) && (!order.delivery_id || order.delivery_status === 'canceled' || order.delivery_status === 'failed') && (
            <Button onClick={() => actions.onCancel(order.id)} variant="ghost">{i18n.t('Cancel')}</Button>
          )}
          {order.payment_terms && order.payment_status !== 'paid' && (
            <Button onClick={() => actions.onMarkPaid(order.id)} variant="ghost">{i18n.t('Mark Paid')}</Button>
          )}
        </div>
      </div>

      {order.shipping_address && (
        <div className="mt-3 pt-3 border-t border-border">
          <p className="text-xs text-ink-dim mb-1">{i18n.t('Ship to:')}</p>
          <p className="text-xs text-ink-muted">
            {formatAddress(typeof order.shipping_address === 'string' ? JSON.parse(order.shipping_address) : order.shipping_address, i18n.t('Blk'), i18n.t('Bldg'))}
          </p>
        </div>
      )}
      {order.items && order.items.length > 0 && (
        <div className="mt-3 pt-3 border-t border-border">
          <p className="text-xs text-ink-dim mb-1">{i18n.t('Items:')}</p>
          {order.items.map((item: OrderItem) => (
            <div key={item.id} className="text-xs text-ink-muted">
              {locale === 'ar' ? item.product_name_ar : item.product_name_en}
              {(locale === 'ar' ? item.variant_name_ar : item.variant_name_en) && ` — ${locale === 'ar' ? item.variant_name_ar : item.variant_name_en}`}
              {' '}× {item.quantity} @ {formatKWD(item.unit_price)}
            </div>
          ))}
        </div>
      )}

      {order.status === 'confirmed' && order.upi_status === 'paid' && !order.delivery_id && (
        <div className="mt-3 pt-3 border-t border-border">
          <p className="text-xs text-ink-dim mb-2 font-semibold">{i18n.t('Dispatch Delivery')}</p>
          <div className="flex gap-2 items-end flex-wrap">
            <select aria-label={i18n.t('Pickup')} value={branch} onChange={e => setBranch(e.target.value)} disabled={dispatchLoading === order.id} className="p-2 rounded border border-border bg-surface-raised">
              {!order.delivery_branch && <option value="">{i18n.t('Default')}</option>}
              {['fahad', 'qurain', 'bneid'].map(key => <option key={key} value={key}>{branchDisplayName(key)}</option>)}
            </select>
            <Button onClick={() => actions.onDispatch(order.id, branch || undefined)} disabled={dispatchLoading === order.id}>
              {dispatchLoading === order.id ? i18n.t('Dispatching...') : i18n.t('Dispatch')}
            </Button>
          </div>
          {dispatchError[order.id] && <p className="text-xs text-destructive mt-1">{dispatchError[order.id]}</p>}
        </div>
      )}

      {order.delivery_id === 'reserving' ? (
        <p className="text-warning text-sm">{order.delivery_status === 'booking_unknown' ? i18n.t('Booking unconfirmed. Check with Armada before requesting another driver.') : i18n.t('Dispatching...')}</p>
      ) : order.delivery_id && (
        <div className="mt-3 pt-3 border-t border-border">
          <p className="text-xs text-ink-dim mb-1 font-semibold">{i18n.t('Delivery Status')}:</p>
          <div className="space-y-1">
            <p><span className="text-ink-dim">ID:</span> {order.delivery_id}</p>
            <p>
              <span className="text-ink-dim">{i18n.t('Status')}:</span>{' '}
              <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${
                order.delivery_status === 'completed' ? 'bg-success-subtle text-success' :
                order.delivery_status === 'failed' || order.delivery_status === 'canceled' ? 'bg-error-subtle text-destructive' :
                order.delivery_status === 'en_route' ? 'bg-info-subtle text-info' :
                'bg-yellow-100 text-yellow-800'
              }`}>
                {order.delivery_status === 'retry_unknown' ? i18n.t('Booking unconfirmed. Check with Armada before requesting another driver.')
                  : order.delivery_status === 'retrying' || order.delivery_status === 'retry_queued' ? i18n.t('Retrying...')
                    : order.delivery_status || i18n.t('Unknown')}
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
            {['pending', 'dispatched', 'accepted', 'waiting_pack', 'retry_unknown', 'retry_queued'].includes(order.delivery_status ?? '') && (
              <Button onClick={() => actions.onCancelDelivery(order.id)} variant="ghost" disabled={cancellingDelivery === order.id}>
                {cancellingDelivery === order.id ? (i18n.t('Cancelling...')) : (i18n.t('Cancel Delivery'))}
              </Button>
            )}
            {order.delivery_status === 'failed' && order.status === 'confirmed' && (
              <Button onClick={() => actions.onRetryDelivery(order.id)} variant="ghost" disabled={retryingDelivery === order.id}>
                {retryingDelivery === order.id ? (i18n.t('Retrying...')) : (i18n.t('Retry Delivery'))}
              </Button>
            )}
            {dispatchError[order.id] && <p className="text-xs text-destructive mt-1">{dispatchError[order.id]}</p>}
          </div>
        </div>
      )}
    </div>
  )
}
