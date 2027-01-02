import { useEffect, useRef } from 'react'
import { useLingui } from '@lingui/react'
import { ShopIcon } from '../../components/shop/ShopIcon'
import { focusInView } from '../../lib/focusInView'
import { countryAbroad, countryName } from '../../lib/abroad'
import { courierLabel, customsLabel, orderTime, paymentLabel, statusLabel, statusTone, stepLabel } from '../../lib/orderLabels'
import { mainStep, orderSteps, type OrderStep } from '../../lib/orderSteps'
import { formatKWD } from '../../lib/pricing'
import type { AdminOrder, Permission } from '../../lib/types'
import type { OrderResult } from './useOrderChanges'

/** The outcome of the last change. Takes keyboard focus when the control staff used is gone. */
export function ResultText({ result }: { result?: OrderResult }) {
  const text = useRef<HTMLParagraphElement>(null)
  const message = result?.text
  useEffect(() => {
    if (message && document.activeElement === document.body) focusInView(text.current)
  }, [message])
  return <>
    <p ref={result?.failed ? undefined : text} role="status" tabIndex={-1} className="text-sm font-semibold empty:sr-only outline-none">{!result?.failed && message}</p>
    {result?.failed && <p ref={text} role="alert" tabIndex={-1} className="text-sm font-semibold text-destructive outline-none">{message}</p>}
  </>
}

export function PaymentLabel({ order }: { order: AdminOrder }) {
  const { i18n } = useLingui()
  return order.payment_review_required ? i18n.t('Payment needs review') : paymentLabel(order)
}

function Marked({ text, digits }: { text: string; digits: string }) {
  const at = digits ? text.indexOf(digits) : -1
  return at < 0 ? text : <>{text.slice(0, at)}<mark className="bg-primary-dim/50 text-inherit">{digits}</mark>{text.slice(at + digits.length)}</>
}

interface OrderRowProps {
  order: AdminOrder
  locale: string
  /** Digits staff searched for, to show why this order matched. */
  digits?: string
  can: (permission: Permission) => boolean
  busy: boolean
  result?: OrderResult
  open: () => void
  act: (step: OrderStep) => void
}

export function OrderRow({ order, locale, digits, can, busy, result, open, act }: OrderRowProps) {
  const { i18n } = useLingui()
  const { id, status, delivery_status: delivery } = order
  const step = mainStep(order, orderSteps(order), can)
  const label = step && stepLabel(step, order, true)
  const phone = order.contact_phone ?? order.user_phone
  const abroad = countryAbroad(order)
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button type="button" data-order={id} aria-haspopup="dialog" onClick={open}
          className="flex-[1_1_9rem] min-w-0 min-h-12 text-start cursor-pointer enabled:hover:text-primary-text">
          <span className="block font-semibold"><bdi>#<Marked text={String(id)} digits={digits ?? ''} /></bdi> {locale === 'ar' ? order.user_name_ar : order.user_name_en}</span>
          {digits !== undefined && phone && <bdi dir="ltr" className="block text-sm"><Marked text={phone} digits={digits.length > 2 ? digits : ''} /></bdi>}
          <span className="block text-sm"><bdi>{formatKWD(order.total)}</bdi> · <bdi>{orderTime(order.created_at, locale)}</bdi></span>
        </button>
        {step && <button type="button" onClick={() => { if (!busy) act(step) }} aria-disabled={busy}
          aria-label={i18n.t('{action}, order {id}', { action: label, id })}
          className={`flex-[0_1_7rem] min-w-min min-h-12 px-2 py-1.5 text-sm font-semibold leading-tight text-center cursor-pointer aria-disabled:opacity-60 motion-safe:active:scale-[0.98] ${
            step === 'check' ? 'border border-ink-muted bg-surface-raised' : 'bg-primary-button text-white'}`}>
          {label}
        </button>}
      </div>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1.5 text-sm [&_svg]:size-4.5 [&_svg]:flex-none [&_svg]:text-ink-muted [&>span]:inline-flex [&>span]:items-center [&>span]:gap-1">
        <span className={`font-semibold ${statusTone(status)}`}><span className="sr-only">{i18n.t('Fulfilment')}: </span>{statusLabel(status)}</span>
        <span><ShopIcon name={order.payment_method === 'cash_on_delivery' ? 'cash' : 'card'} /><span className="sr-only">{i18n.t('Payment')}: </span><PaymentLabel order={order} /></span>
        {status !== 'placed' && <span className={delivery === 'failed' ? 'text-destructive' : ''}>
          <span className="rtl:-scale-x-100"><ShopIcon name="truck" /></span><span className="sr-only">{i18n.t('Delivery')}: </span>{courierLabel(order)}
        </span>}
      </p>
      {abroad && <p className="text-sm">{[countryName(abroad), i18n.t('Pack N Move'), order.duties, order.customs_status && customsLabel(order.customs_status)].filter(Boolean).join(' · ')}</p>}
      <ResultText result={result} />
    </li>
  )
}
