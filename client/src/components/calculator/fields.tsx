/* eslint-disable react-refresh/only-export-components */
import type { CSSProperties, ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { i18n } from '@lingui/core'
import { useLingui } from '@lingui/react'
import { formatPercent, formatSmall, formatVolume, formatWeight, lowestAmount, mostDigits, parseNumber, plain, roundDown, tooManyDigits, weightDigits, type Fraction } from '../../lib/calculator'

/** Keeps a number or sign in order inside a translated Arabic sentence. */
export const ltr = (text: string | number) => `\u2066${text}\u2069`
/** Keeps a typed name from reordering the sentence around it. */
export const named = (name: string) => `\u2068${name}\u2069`
export const percentText = (value: number) => ltr(`${formatSmall(value)}%`)
/** A strength as it was typed, so that two packs never look the same. */
export const exactPercent = (value: number) => ltr(`${plain(value)}%`)
/** A total above 100%, which must not round to 100%. */
export const overText = (value: number) => formatSmall(value) === '100' ? ltr('>100%') : percentText(value)
/** A highest strength, rounded down. */
export const highestText = (value: Fraction) => ltr(`${roundDown(value) || '<0.0001'}%`)
export const weightText = (grams: number) => `${ltr(formatWeight(grams))} ${i18n.t('g')}`

export function Amount({ children, unit }: { children: ReactNode; unit: string }) {
  // The length lets a very long answer shrink to fit.
  const style = typeof children === 'string' ? { '--length': children.length } as CSSProperties : undefined
  return <span className="calc-amount" style={style}><bdi dir="ltr">{children}</bdi> <span className="calc-unit">{unit}</span></span>
}
export const Percent = ({ value }: { value: number }) => <bdi dir="ltr">{formatPercent(value)}%</bdi>
export const Weight = ({ grams }: { grams: number }) => <Amount unit={i18n.t('g')}>{formatWeight(grams)}</Amount>
export const Volume = ({ ml }: { ml: number }) => <Amount unit={i18n.t('ml')}>{formatVolume(ml)}</Amount>
export const aboutVolume = (ml: number) => ml > 0 && ml < 0.05 ? i18n.t('less than {volume} ml', { volume: ltr(0.1) }) : i18n.t('about {volume} ml', { volume: ltr(formatVolume(ml)) })
export const Money = ({ value }: { value: number }) => <Amount unit={i18n.t('KWD')}>{value.toFixed(3)}</Amount>

/**
 * Makes a change, then moves the focus to a box that is new or was hidden before it.
 * WebKit does not always scroll to a box that takes the focus while the page changes height.
 */
export function changeThenFocus(change: () => void, id: string, block: ScrollLogicalPosition = 'nearest') {
  flushSync(change)
  const target = document.getElementById(id)
  target?.focus()
  target?.scrollIntoView({ block })
}

/** What a column of weights needs to line up: whether any has three decimals, and the longest one for the type size. */
export function weightColumn(weights: number[]) {
  const long = weights.some(weight => weightDigits(weight) === 3)
  const whole = Math.max(1, ...weights.map(weight => formatWeight(weight).indexOf('.')))
  return { long, style: { '--chars': whole + (long ? 4 : 3) } as CSSProperties }
}

/** A weight in a column. A hidden zero keeps the decimal points close to one line when another weight has three decimals. */
export function ColumnWeight({ grams, long }: { grams: number; long: boolean }) {
  const zero = long && weightDigits(grams) === 2 && <i aria-hidden="true">0</i>
  const arabic = i18n.locale === 'ar'
  return <><Amount unit={i18n.t('g')}>{formatWeight(grams)}{arabic && zero}</Amount>{!arabic && zero}</>
}

/** A label with a shorter one for phones. */
export const Both = ({ full, short }: { full: string; short: string }) =>
  <><span className="calc-full">{full}</span><span className="calc-short">{short}</span></>

interface BoxProps {
  id: string
  label: ReactNode
  value: string
  onValue: (value: string) => void
  /** A unit, or a second control that chooses it. */
  suffix?: ReactNode
  invalid?: boolean
  /** Marks a price that the cost still needs. */
  missing?: boolean
  describedBy?: string
  className?: string
  /** Names keep the page's direction and keyboard. */
  words?: boolean
  /** Accepts additions such as 1+0.5. The phone's number pad has no plus, so the box shows one. */
  sum?: string
  placeholder?: string
}

export function Box({ id, label, value, onValue, suffix, invalid, missing, describedBy, className = '', words, sum, placeholder }: BoxProps) {
  return <div className={`calc-box ${className}`}>
    <label htmlFor={id}>{label}</label>
    <div className="calc-box-in">
      <input id={id} value={value} placeholder={placeholder} autoComplete="off" enterKeyHint="next"
        {...words ? { className: 'calc-words', maxLength: 80 } : { inputMode: 'decimal', dir: 'ltr' }}
        aria-invalid={invalid || undefined} aria-describedby={describedBy} data-missing={missing || undefined}
        onChange={event => onValue(event.target.value)} onFocus={event => { if (!event.target.value.includes('+')) event.target.select() }} />
      {sum && <button type="button" className="calc-plus" aria-label={sum} onMouseDown={event => event.preventDefault()} onClick={() => {
        onValue(`${value}+`)
        const input = document.getElementById(id) as HTMLInputElement
        input.focus()
        requestAnimationFrame(() => input.setSelectionRange(input.value.length, input.value.length))
      }}>+</button>}
      {typeof suffix === 'string' ? <span className="calc-unit">{suffix}</span> : suffix}
    </div>
  </div>
}

export function UnitSelect({ label, value, onValue }: { label: string; value: 'g' | 'ml'; onValue: (unit: 'g' | 'ml') => void }) {
  return <select className="calc-unit-select" aria-label={label} value={value} onChange={event => onValue(event.target.value === 'ml' ? 'ml' : 'g')}>
    <option value="g">{i18n.t('g')}</option>
    <option value="ml">{i18n.t('ml')}</option>
  </select>
}

/** A material's name, which looks like text until it is edited. */
export function NameBox({ id, label, value, placeholder, onValue }: { id: string; label: string; value: string; placeholder: string; onValue: (value: string) => void }) {
  return <div className="calc-name">
    <label className="sr-only" htmlFor={id}>{label}</label>
    <input id={id} value={value} dir={value ? 'auto' : undefined} placeholder={placeholder} autoComplete="off" enterKeyHint="next" maxLength={80} onChange={event => onValue(event.target.value)} />
  </div>
}

/** The message for a number that is too long or too small to calculate with. */
export function smallText(typed: string | number) {
  if (typeof typed === 'string' && tooManyDigits(typed)) return i18n.t('Check the marked box. Use no more than {limit} digits.', { limit: ltr(mostDigits) })
  const value = typeof typed === 'string' ? parseNumber(typed) : typed
  return value && value < lowestAmount ? i18n.t('Check the marked box. The smallest number it takes is {low}.', { low: ltr(plain(lowestAmount)) }) : undefined
}

/** The message for a box whose text is not a number, or whose number is out of range. */
export function useRangeText() {
  const { i18n } = useLingui()
  return (high: number | string, typed: string | number) => smallText(typed)
    ?? (Number.isNaN(typeof typed === 'string' ? parseNumber(typed) : typed)
      ? i18n.t('Check the marked box. Type a plain number such as {whole} or {decimal}, without a mark between thousands.', { whole: ltr(1000), decimal: ltr('2.5') })
      : i18n.t('Check the marked box. It needs a number above {low} and no more than {high}.', { low: ltr(0), high: ltr(high) }))
}

export const solventNames = () => ({ ethanol: i18n.t('Ethanol {strength}', { strength: ltr('96%') }), dpg: 'DPG', ipm: 'IPM', tec: 'TEC' })
