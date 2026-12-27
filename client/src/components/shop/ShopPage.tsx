import { useEffect, useRef, useState, type ComponentProps, type InputHTMLAttributes, type ReactNode, type Ref } from 'react'
import { Link, type LinkProps } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { Button } from '../Button'
import { Input, Textarea } from '../Input'
import { ShopIcon } from './ShopIcon'
import './pages.css'

interface HeadProps {
  title: ReactNode
  intro?: ReactNode
  orderId?: number | string
  action?: ReactNode
  headingRef?: Ref<HTMLHeadingElement>
}

export function PageHead({ title, intro, orderId, action, headingRef }: HeadProps) {
  const { i18n } = useLingui()
  return <header className="shop-head">
    <div>
      <h1 ref={headingRef} tabIndex={headingRef ? -1 : undefined}>{title}</h1>
      {orderId && <p className="shop-order-id">{i18n.t('Order ID')} <bdi>#{orderId}</bdi></p>}
      {intro && <p>{intro}</p>}
    </div>
    {action}
  </header>
}

/** The title on one side and the form or next steps on a sand panel beside it. Phones stack them. */
export function SplitPage({ children, ...head }: HeadProps & { children: ReactNode }) {
  return <div className="shop-page shop-split">
    <PageHead {...head} />
    <div className="shop-panel">{children}</div>
  </div>
}

type FieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'onChange'> & {
  id: string
  label: string
  value: string
  onValue: (value: string) => void
  note?: string
  /** Shares its row with the next field. */
  half?: boolean
  /** Turns the field into a text area. */
  rows?: number
}

export function Field({ id, label, note, half, rows, type, onValue, ...props }: FieldProps) {
  const { i18n } = useLingui()
  const [shown, setShown] = useState(false)
  const control = { id, 'aria-describedby': note ? `${id}-note` : undefined }
  return <div className={`shop-field${half ? ' shop-half' : ''}`}>
    <label htmlFor={id}>{label}</label>
    {rows ? <Textarea {...control} rows={rows} name={props.name} value={props.value} required={props.required} maxLength={props.maxLength}
      onChange={event => onValue(event.target.value)} />
      : type === 'password' ? <div className="shop-password">
        <Input {...props} {...control} type={shown ? 'text' : type} onChange={event => onValue(event.target.value)} />
        <button type="button" onClick={() => setShown(!shown)} aria-label={shown ? i18n.t('Hide password') : i18n.t('Show password')}>
          <ShopIcon name={shown ? 'eyeOff' : 'eye'} />
        </button>
      </div>
        : <Input {...props} {...control} type={type} onChange={event => onValue(event.target.value)} />}
    {note && <small id={`${id}-note`}>{note}</small>}
  </div>
}

export function FormError({ children }: { children: ReactNode }) {
  return children ? <p role="alert" className="shop-error">{children}</p> : null
}

/** Keeps its focus while the form is sent, which a disabled button would lose. Only a new press sends the form again. */
export function SubmitButton({ busy, ...props }: ComponentProps<typeof Button> & { busy: boolean }) {
  const button = useRef<HTMLButtonElement>(null)
  // A press that starts while the form is being sent can end after it fails.
  const pointerReady = useRef(true), spaceReady = useRef(false)
  useEffect(() => {
    // The error above can push the button out of view.
    if (!busy && document.activeElement === button.current) button.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
  }, [busy])
  return <Button ref={button} type="submit" aria-disabled={busy || undefined}
    onPointerDown={() => { pointerReady.current = !busy }}
    onClick={event => {
      if (busy || (event.detail && !pointerReady.current)) event.preventDefault()
      pointerReady.current = true
      spaceReady.current = false
    }}
    onKeyDown={event => {
      if (event.key !== 'Enter' && event.key !== ' ') return
      if (event.key === ' ' && !event.repeat) spaceReady.current = !busy
      if (busy || event.repeat) event.preventDefault()
    }}
    onKeyUp={event => { if (event.key === ' ' && !spaceReady.current) event.preventDefault() }}
    {...props} />
}

export function ButtonLink({ variant = 'primary', ...props }: LinkProps & { variant?: 'primary' | 'secondary' }) {
  return <Link {...props} data-variant={variant} className="shared-button shop-button" />
}
