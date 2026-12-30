import type { KeyboardEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { Both } from '../components/calculator/fields'
import { FormulaTool } from '../components/calculator/FormulaTool'
import { AccordTool, AlcoholTool, DiluteTool, IfraTool } from '../components/calculator/OtherTools'
import { Seo } from '../components/Seo'
import '../components/shop/pages.css'
import '../components/calculator/calculator.css'

/** Enter moves to the next box, as the phone keyboard's Next key promises. Rows of the formula handle it first. */
function toNextBox(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== 'Enter' || event.defaultPrevented || event.nativeEvent.isComposing) return
  if (!(event.target instanceof HTMLInputElement) || !event.target.enterKeyHint) return
  const boxes = [...event.currentTarget.querySelectorAll<HTMLInputElement>('input[enterkeyhint]')].filter(box => box.offsetParent)
  boxes[boxes.indexOf(event.target) + 1]?.focus()
}

export function CalculatorPage() {
  const { i18n } = useLingui()
  const [params] = useSearchParams()
  const tools = [
    { id: 'formula', full: i18n.t('Formula and cost'), short: i18n.t('Formula'), Tool: FormulaTool },
    { id: 'dilute', full: i18n.t('Dilute a material'), short: i18n.t('Dilute'), Tool: DiluteTool },
    { id: 'alcohol', full: i18n.t('Alcohol and water'), short: i18n.t('Alcohol'), Tool: AlcoholTool },
    { id: 'accord', full: i18n.t('Accord ratios'), short: i18n.t('Accord'), Tool: AccordTool },
    { id: 'ifra', full: i18n.t('IFRA limits'), short: 'IFRA', Tool: IfraTool },
  ]
  const current = tools.find(tool => tool.id === params.get('tool')) ?? tools[0]

  return <div className="shop-page calc">
    <Seo title={i18n.t('Perfume calculator')} description={i18n.t('Free calculator for perfume makers: formula weights and cost, dilution, alcohol and water, accords and IFRA limits.')} />
    <h1>{i18n.t('Perfume calculator')}</h1>
    <nav className="calc-tools" aria-label={i18n.t('Calculator tools')}>
      {tools.map(({ id, full, short }) => <Link key={id} to={id === 'formula' ? '/calculator' : `/calculator?tool=${id}`} preventScrollReset aria-current={id === current.id ? 'page' : undefined}><Both full={full} short={short} /></Link>)}
    </nav>
    {/* Every tool stays mounted, so its numbers are still there after a look at another one. */}
    {tools.map(({ id, Tool }) => <div key={id} className="calc-panel" hidden={id !== current.id} onKeyDown={toNextBox}><Tool active={id === current.id} /></div>)}
  </div>
}
