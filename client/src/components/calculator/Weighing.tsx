import { useEffect, useRef } from 'react'
import { useLingui } from '@lingui/react'
import { ShopIcon } from '../shop/ShopIcon'
import { ColumnWeight, ltr, Weight, weightColumn } from './fields'

/** One thing to weigh. The weighing screen and the printed sheet show the same list. */
export interface Pour {
  /** Holds what is weighed and how much, so a poured mark ends when either changes. */
  id: string
  name: string
  /** The strength of the bottle to pour from, or the solvent's volume. */
  detail: string
  weight: number
  /** Less than a 0.01 g scale can weigh. */
  small?: boolean
}

function TooSmall() {
  const { i18n } = useLingui()
  return <span className="calc-too-small">{i18n.t('Too small for a {scale} g scale.', { scale: ltr('0.01') })}</span>
}

interface Props {
  pours: Pour[]
  total: number
  summary: string
  /** A warning for a bottle given in ml, whose weight depends on the densities. */
  estimate?: string | false
}

export function WeighingScreen({ pours, total, summary, estimate, poured, onPoured, onClose }: Props & { poured: readonly string[]; onPoured: (poured: string[]) => void; onClose: () => void }) {
  const { i18n } = useLingui()
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal()
    // The phone stays awake beside the scale. The browser drops the lock whenever the page is hidden.
    let lock: WakeLockSentinel | undefined, closed = false
    async function stayAwake() {
      if (document.visibilityState !== 'visible') return
      try {
        const next = await navigator.wakeLock?.request('screen')
        // Hiding and showing the page can ask again before the first answer. One lock is enough.
        if (closed || (lock && !lock.released)) void next?.release()
        else lock = next
      } catch { /* The browser can refuse, such as on a low battery. */ }
    }
    void stayAwake()
    document.addEventListener('visibilitychange', stayAwake)
    return () => {
      closed = true
      document.removeEventListener('visibilitychange', stayAwake)
      void lock?.release()
    }
  }, [])

  const { long, style } = weightColumn(pours.map(pour => pour.weight))
  return <dialog ref={dialog} className="calc-weigh" style={style} aria-labelledby="calc-weigh-title" onClose={onClose}>
    <header>
      <div><h2 id="calc-weigh-title">{i18n.t('Weighing')}</h2><p>{summary}</p></div>
      <button type="button" onClick={() => dialog.current?.close()}>{i18n.t('Close')}</button>
    </header>
    <div className="calc-pours">
      <p className="calc-hint">{i18n.t('Zero the scale before each material. Tap a material once it is poured.')}</p>
      {estimate && <p className="calc-hint">{estimate}</p>}
      {/* Firefox leaves a focused row partly out of view. Scrolling on focus would move the row away from a mouse click. */}
      <ul onKeyUp={event => { if (event.target instanceof HTMLElement) event.target.scrollIntoView({ block: 'nearest' }) }}>{pours.map(pour => {
        const done = poured.includes(pour.id)
        return <li key={pour.id}>
          <button type="button" aria-pressed={done} onClick={() => onPoured(done ? poured.filter(id => id !== pour.id) : [...poured, pour.id])}>
            <span className="calc-who"><strong>{pour.name}</strong> <small>{pour.detail}</small> {pour.small && !done && <TooSmall />} {done && <span className="calc-tick"><ShopIcon name="check" />{i18n.t('Poured')}</span>}</span>
            <span className="calc-big"><ColumnWeight grams={pour.weight} long={long} /></span>
          </button>
        </li>
      })}</ul>
      <footer><span>{i18n.t('Total')}</span><Weight grams={total} /></footer>
    </div>
  </dialog>
}

/** Shown on paper only. */
export function PrintSheet({ pours, total, summary, estimate }: Props) {
  const { i18n } = useLingui()
  return <section className="calc-print">
    <h2>{i18n.t('Weighing sheet')}</h2>
    <p>{summary}</p>
    {estimate && <p>{estimate}</p>}
    <table>
      <thead><tr><td /><th scope="col">{i18n.t('Material')}</th><th scope="col">{i18n.t('Strength')}</th><th scope="col">{i18n.t('Weight')}</th></tr></thead>
      <tbody>{pours.map(pour => <tr key={pour.id}><td><span className="calc-square" /></td><td>{pour.name} {pour.small && <TooSmall />}</td><td>{pour.detail}</td><td><Weight grams={pour.weight} /></td></tr>)}
        {/* Browsers repeat a table footer on every page, where the total would look like that page's. */}
        <tr className="calc-print-total"><td /><td colSpan={2}>{i18n.t('Total')}</td><td><Weight grams={total} /></td></tr></tbody>
    </table>
  </section>
}
