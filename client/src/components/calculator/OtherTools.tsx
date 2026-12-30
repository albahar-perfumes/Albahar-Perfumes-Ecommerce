import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLingui } from '@lingui/react'
import {
  above, accordParts, accordSteps, alcoholForBatch, bottleWeight, dilute, formatSmall, highestAmount, inRange, parseNumber, parsePercent, parsePositive, phototoxicLimit, solvents, substanceLimit, weakenAlcohol,
} from '../../lib/calculator'
import { ShopIcon } from '../shop/ShopIcon'
import { Amount, Box, ColumnWeight, exactPercent, highestText, ltr, NameBox, named, overText, smallText, solventNames, UnitSelect, useRangeText, Volume, Weight, weightColumn } from './fields'

/** The typed text of a tool's boxes, and a shorthand that connects one box to it. */
function useBoxes<T extends Record<string, string>>(prefix: string, initial: T) {
  const [values, setValues] = useState(initial)
  const set = (key: keyof T, value: string) => setValues(now => ({ ...now, [key]: value }))
  const box = (key: keyof T & string) => ({ id: `${prefix}-${key}`, value: values[key], onValue: (value: string) => set(key, value) })
  return { values, set, box }
}

interface Row { id: number; name: string; first: string; second: string }
function useRows(initial: [string, string?][]) {
  const [rows, setRows] = useState<Row[]>(() => initial.map(([first, second = ''], id) => ({ id, name: '', first, second })))
  return {
    rows,
    change: (id: number, part: Partial<Row>) => setRows(now => now.map(row => row.id === id ? { ...row, ...part } : row)),
    add: () => setRows(now => [...now, { id: Math.max(...now.map(row => row.id)) + 1, name: '', first: '', second: '' }]),
    remove: (id: number) => setRows(now => now.filter(row => row.id !== id)),
  }
}

const wrongNumber = (value: number | undefined) => Number.isNaN(value)

/** The first box with a wrong number, for the message about it. */
type Typed = [value: number | undefined, text: string, highest: number | string]
const firstWrong = (boxes: Typed[]) => boxes.find(([value]) => wrongNumber(value))

/** The questions share one layout: choose, type, read the answer. */
function Tool<Mode extends string>({ title, question, modes, mode, onMode, fields, rows, answer, problem, note, children }: {
  title: string
  question: string
  modes: Record<Mode, string>
  mode: Mode
  onMode: (mode: Mode) => void
  fields: ReactNode
  rows?: ReactNode
  /** Accords show their answer beside each row instead. */
  answer?: ReactNode
  problem?: string | false
  note?: string | false
  children?: ReactNode
}) {
  return <section className={`calc-tool${answer === undefined ? ' calc-one' : ''}`}>
    <h2>{title}</h2>
    <fieldset className="calc-modes">
      <legend>{question}</legend>
      {(Object.keys(modes) as Mode[]).map(key => <label key={key}><input type="radio" name={title} checked={key === mode} onChange={() => onMode(key)} /><span>{modes[key]}</span></label>)}
    </fieldset>
    <div className="calc-work">
      <div><div className="calc-fields">{fields}</div>{rows}</div>
      {answer !== undefined && <div className="calc-answer" aria-live="polite" aria-atomic="true">{answer}</div>}
    </div>
    <div className="calc-alert" role="alert">{problem && <p>{problem}</p>}</div>
    {note && <p className="calc-caution">{note}</p>}
    {children}
  </section>
}

function Answers({ items, warning }: { items: ([label: string, value: ReactNode, main?: true] | false)[] | undefined; warning?: string | false }) {
  const { i18n } = useLingui()
  if (!items) return <p>{i18n.t('Fill in the boxes to see the answer.')}</p>
  return <>
    <dl>{items.map(item => item && <div key={item[0]} className={item[2] && 'calc-main'}><dt>{item[0]}</dt><dd>{item[1]}</dd></div>)}</dl>
    {warning && <p>{warning}</p>}
  </>
}

function RowList({ list, prefix, placeholder, cells, weights }: {
  list: ReturnType<typeof useRows>
  prefix: string
  placeholder: (i: number) => string
  cells: (row: Row, i: number) => ReactNode
  /** Undefined entries leave the column empty. Leave the list out for a table without weights. */
  weights?: { rows: number[] | undefined; total: number | undefined }
}) {
  const { i18n } = useLingui()
  const focusNext = useRef<string>(undefined)
  useEffect(() => {
    if (!focusNext.current) return
    document.getElementById(focusNext.current)?.focus()
    focusNext.current = undefined
  })
  const { long, style } = weightColumn(weights?.rows ? [...weights.rows, weights.total ?? 0] : [])
  return <div className={`calc-sheet calc-side-sheet${weights ? '' : ' calc-no-out'}`} style={style}>
    {list.rows.map((row, i) => <div key={row.id} className="calc-line" role="group" aria-label={row.name || placeholder(i)}>
      <div className="calc-cells">
        <NameBox id={`${prefix}-${row.id}-name`} label={i18n.t('Material name')} value={row.name} placeholder={placeholder(i)} onValue={name => list.change(row.id, { name })} />
        {cells(row, i)}
        <button type="button" className="calc-drop" disabled={list.rows.length < 2} aria-label={i18n.t('Remove {name}', { name: named(row.name || placeholder(i)) })}
          onClick={() => { list.remove(row.id); focusNext.current = `${prefix}-add` }}><ShopIcon name="close" /></button>
      </div>
      {weights && <div className="calc-out"><span className="calc-weight">{weights.rows && <ColumnWeight grams={weights.rows[i]} long={long} />}</span></div>}
    </div>)}
    <div className="calc-line calc-add">
      <div className="calc-cells"><button id={`${prefix}-add`} type="button" onClick={() => {
        list.add()
        focusNext.current = `${prefix}-${Math.max(...list.rows.map(row => row.id)) + 1}-name`
      }}><ShopIcon name="plus" />{i18n.t('Add a material')}</button></div>
      {weights && <div className="calc-out" />}
    </div>
    {weights && <div className="calc-line calc-sum">
      <div className="calc-cells"><strong>{i18n.t('Total')}</strong></div>
      <div className="calc-out"><span className="calc-weight">{weights.rows && weights.total !== undefined && <ColumnWeight grams={weights.total} long={long} />}</span></div>
    </div>}
  </div>
}

export function DiluteTool() {
  const { i18n } = useLingui()
  const rangeText = useRangeText()
  const [mode, setMode] = useState<'total' | 'material' | 'solvent' | 'again'>('total')
  const [unit, setUnit] = useState<'g' | 'ml'>('g')
  const [solvent, setSolvent] = useState<keyof typeof solvents>('ethanol')
  const { values, box } = useBoxes('calc-dilute', { total: '100', material: '10', solvent: '90', current: '100', wanted: '10', share: '20', density: '0.95' })
  const current = parsePercent(values.current), wanted = parsePercent(values.wanted), share = parsePercent(values.share)
  const amount = mode === 'again' ? undefined : parsePositive(values[mode]), density = parsePositive(values.density, 5)
  const byVolume = mode === 'total' && unit === 'ml'
  const grams = amount && byVolume ? wanted && density && bottleWeight(amount, wanted, density, solvents[solvent]) : amount
  const answer = mode !== 'again' && grams && current && wanted ? dilute(mode, grams, current, wanted) : undefined
  const tooWeak = mode !== 'again' && !!current && !!wanted && (wanted > current || (mode === 'solvent' && wanted === current))
  const wrong = firstWrong([...mode === 'again' ? [] : [[amount, values[mode], highestAmount] satisfies Typed], [current, values.current, '100%'],
    mode === 'again' ? [share, values.share, '100%'] : [wanted, values.wanted, '100%'], ...byVolume ? [[density, values.density, 5] satisfies Typed] : []])
  const gram = i18n.t('g')

  return <Tool title={i18n.t('Dilute a material')} question={i18n.t('What do you know?')} mode={mode} onMode={setMode}
    modes={{ total: i18n.t('The total I need'), material: i18n.t('My material weight'), solvent: i18n.t('My solvent weight'), again: i18n.t('I add a dilution to a mix') }}
    fields={<>
      {mode === 'total' && <Box {...box('total')} label={i18n.t('Total you need')} invalid={wrongNumber(amount)} suffix={<UnitSelect label={i18n.t('Size unit')} value={unit} onValue={setUnit} />} />}
      {mode === 'material' && <Box {...box('material')} label={i18n.t('Material you have')} invalid={wrongNumber(amount)} suffix={gram} />}
      {mode === 'solvent' && <Box {...box('solvent')} label={i18n.t('Solvent you have')} invalid={wrongNumber(amount)} suffix={gram} />}
      <Box {...box('current')} label={i18n.t('Strength now')} invalid={wrongNumber(current)} suffix="%" />
      {mode === 'again' ? <Box {...box('share')} label={i18n.t('Its share of the new mix')} invalid={wrongNumber(share)} suffix="%" />
        : <Box {...box('wanted')} label={i18n.t('Strength you want')} invalid={wrongNumber(wanted) || tooWeak} suffix="%" />}
      {byVolume && <>
        <div className="calc-box"><label htmlFor="calc-dilute-solvent-type">{i18n.t('Solvent')}</label><div className="calc-box-in">
          <select id="calc-dilute-solvent-type" value={solvent} onChange={event => setSolvent(event.target.value as keyof typeof solvents)}>
            {Object.entries(solventNames()).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </div></div>
        <Box {...box('density')} label={i18n.t('Oil density')} invalid={wrongNumber(density)} suffix={i18n.t('g/ml')} />
      </>}
    </>}
    problem={wrong ? rangeText(wrong[2], wrong[1])
      : tooWeak && (mode === 'solvent' ? i18n.t('The strength you want must be lower than the strength now.') : i18n.t('The strength you want cannot be higher than the strength now.'))}
    answer={<Answers items={mode === 'again' ? current && share ? [[i18n.t('New strength'), <bdi dir="ltr">{formatSmall(current * share / 100)}%</bdi>, true]] : undefined
      : answer && [
        mode !== 'material' && [i18n.t('Material'), <Weight grams={answer.material} />, true],
        mode !== 'solvent' && [i18n.t('Solvent'), <Weight grams={answer.solvent} />, true],
        (mode !== 'total' || byVolume) && [i18n.t('Total'), <Weight grams={answer.total} />],
      ]} />}
    note={byVolume && i18n.t('These weights are estimates. They depend on the densities of the oil and the solvent.')} />
}

export function AlcoholTool() {
  const { i18n } = useLingui()
  const rangeText = useRangeText()
  const [mode, setMode] = useState<'weaken' | 'batch'>('weaken')
  const { values, box } = useBoxes('calc-alcohol', { volume: '1000', batch: '100', oil: '20', current: '96', wanted: '80' })
  const current = parsePercent(values.current), wanted = parsePercent(values.wanted)
  const volume = parsePositive(values.volume), batch = parsePositive(values.batch), typedOil = inRange(parseNumber(values.oil))
  const oil = typedOil !== undefined && typedOil >= 100 ? NaN : typedOil
  const tooWeak = !!current && !!wanted && wanted > current
  const wrong = firstWrong([mode === 'weaken' ? [volume, values.volume, highestAmount] : [batch, values.batch, highestAmount], [current, values.current, '100%'], [wanted, values.wanted, '100%']])
  const wrongOil = mode === 'batch' && wrongNumber(oil)
  const weaker = mode === 'weaken' && volume && current && wanted ? weakenAlcohol(volume, current, wanted) : undefined
  const mix = mode === 'batch' && batch && oil !== undefined && !wrongOil && current && wanted ? alcoholForBatch(batch, oil, current, wanted) : undefined

  return <Tool title={i18n.t('Alcohol and water')} question={i18n.t('What are you making?')} mode={mode} onMode={setMode}
    modes={{ weaken: i18n.t('Weaker alcohol'), batch: i18n.t('Alcohol for a perfume') }}
    fields={<>
      {mode === 'weaken' ? <Box {...box('volume')} label={i18n.t('Alcohol you have')} invalid={wrongNumber(volume)} suffix={i18n.t('ml')} /> : <>
        <Box {...box('batch')} label={i18n.t('Whole perfume weight')} invalid={wrongNumber(batch)} suffix={i18n.t('g')} />
        <Box {...box('oil')} label={i18n.t('Oil share')} invalid={wrongNumber(oil)} suffix="%" />
      </>}
      <Box {...box('current')} label={i18n.t('Alcohol strength now')} invalid={wrongNumber(current)} suffix="%" />
      <Box {...box('wanted')} label={i18n.t('Alcohol strength you want')} invalid={wrongNumber(wanted) || tooWeak} suffix="%" />
    </>}
    problem={wrong ? rangeText(wrong[2], wrong[1])
      : wrongOil ? smallText(values.oil) ?? i18n.t('Check the marked box. The oil share is a number from {low} to less than {high}.', { low: ltr('0%'), high: ltr('100%') })
      : tooWeak && i18n.t('The strength you want cannot be higher than the strength now.')}
    answer={<Answers items={weaker ? [
      [i18n.t('Water to add'), <><Volume ml={weaker.waterMl} /><small><Weight grams={weaker.water} /></small></>, true],
      [i18n.t('You get'), <Volume ml={weaker.finalMl} />],
    ] : mix && batch && oil !== undefined ? [
      [i18n.t('Alcohol'), <><Weight grams={mix.alcohol} /><small><Volume ml={mix.alcoholMl} /></small></>, true],
      [i18n.t('Water'), <><Weight grams={mix.water} /><small><Volume ml={mix.waterMl} /></small></>, true],
      [i18n.t('Oils'), <Weight grams={batch * oil / 100} />],
    ] : undefined} />}
    note={i18n.t('Alcohol strengths are by volume at {temperature}. Water can turn a perfume cloudy, so try a small amount first.', { temperature: ltr('20 °C') })} />
}

export function AccordTool() {
  const { i18n } = useLingui()
  const rangeText = useRangeText()
  const [mode, setMode] = useState<'parts' | 'steps' | 'pair'>('parts')
  const { values, box } = useBoxes('calc-accord', { total: '10', first: '', second: '' })
  const parts = useRows([['6'], ['4'], ['1']]), steps = useRows([['25'], ['40'], ['']])
  const total = parsePositive(values.total)
  const list = mode === 'steps' ? steps : parts
  const numbers = list.rows.map((row, i) => mode === 'steps' && i === list.rows.length - 1 ? 0 : inRange(parseNumber(row.first)))
  // A named material without parts would silently drop out of the accord.
  const missing = (i: number) => numbers[i] === undefined && (mode === 'steps' || !!list.rows[i].name.trim())
  const bad = (value: number | undefined) => wrongNumber(value) || (mode === 'steps' && value !== undefined && value > 100)
  const usable = total && !numbers.some(bad)
  const noParts = mode === 'parts' ? list.rows.filter((_, i) => missing(i)) : []
  const weights = !usable || numbers.some((_, i) => missing(i)) ? undefined
    : (mode === 'parts' ? accordParts : accordSteps)(total, numbers.map(value => value ?? 0))
  const notes = [i18n.t('Base note'), i18n.t('Heart note'), i18n.t('Top note')]
  const placeholder = (i: number) => notes[i] ?? i18n.t('Material {number}', { number: i + 1 })
  const names = [values.first || i18n.t('First material'), values.second || i18n.t('Second material')]
  const wrong = wrongNumber(total) || (mode !== 'pair' && numbers.some(bad))

  return <Tool title={i18n.t('Accord ratios')} question={i18n.t('How do you split the accord?')} mode={mode} onMode={setMode}
    modes={{ parts: i18n.t('In parts'), steps: i18n.t('Step by step'), pair: i18n.t('Two-material trials') }}
    fields={<>
      <Box {...box('total')} label={mode === 'pair' ? i18n.t('Weight of each trial') : i18n.t('Accord weight')} invalid={wrongNumber(total)} suffix={i18n.t('g')} />
      {mode === 'pair' && <>
        <Box {...box('first')} words label={i18n.t('First material')} placeholder={i18n.t('Patchouli oil')} />
        <Box {...box('second')} words label={i18n.t('Second material')} placeholder={i18n.t('Rose oil')} />
      </>}
      {mode === 'steps' && <p className="calc-help">{i18n.t('Each share comes from what the materials above leave.')}</p>}
    </>}
    rows={mode !== 'pair' && <RowList key={mode} list={list} prefix={`calc-${mode}`} placeholder={placeholder} weights={{ rows: weights, total }}
      cells={(row, i) => mode === 'steps' && i === list.rows.length - 1 ? <p className="calc-fills">{i18n.t('Takes the rest')}</p>
        : <Box id={`calc-${mode}-${row.id}-first`} className="calc-cell" label={mode === 'steps' ? i18n.t('Share of the rest') : i18n.t('Parts')} suffix={mode === 'steps' ? '%' : undefined}
          value={row.first} onValue={first => list.change(row.id, { first })} invalid={bad(numbers[i])} missing={missing(i)} />} />}
    answer={mode === 'pair' ? total ? <table>
      <thead><tr><th scope="col">{i18n.t('Ratio')}</th>{names.map((name, i) => <th key={i} scope="col">{name}</th>)}</tr></thead>
      <tbody>{[9, 8, 7, 6, 5, 4, 3, 2, 1].map(first => <tr key={first}><th scope="row"><bdi dir={i18n.locale === 'ar' ? 'rtl' : 'ltr'}>{first} : {10 - first}</bdi></th>
        <td><Weight grams={total * first / 10} /></td><td><Weight grams={total * (10 - first) / 10} /></td></tr>)}</tbody>
    </table> : <Answers items={undefined} /> : undefined}
    problem={!wrong ? noParts.length === 0 ? mode === 'parts' && !numbers.some(Boolean) && i18n.t('Type parts above {low} for at least one material.', { low: ltr(0) }) : i18n.t('Type an amount, or 0 to leave it out: {names}.', { names: noParts.map(row => named(row.name)).join(i18n.locale === 'ar' ? '، ' : ', ') }) : (wrongNumber(total) ? rangeText(highestAmount, values.total) : mode === 'steps' ? smallText(steps.rows.find((_, i) => bad(numbers[i]))?.first ?? '') ?? i18n.t('Check the marked box. Each share is a number from {low} to {high}.', { low: ltr('0%'), high: ltr('100%') }) : rangeText(highestAmount, parts.rows.find(row => wrongNumber(inRange(parseNumber(row.first))))?.first ?? ''))} />
}

/** It opens blank. An example limit could be taken for an official one. */
export function IfraTool() {
  const { i18n } = useLingui()
  const rangeText = useRangeText()
  const [mode, setMode] = useState<'substance' | 'phototoxic' | 'furocoumarins'>('substance')
  const { values, box } = useBoxes('calc-ifra', { substance: '', furocoumarins: '', planned: '' })
  const lists = { substance: useRows([['']]), phototoxic: useRows([[''], ['']]), furocoumarins: useRows([[''], ['']]) }
  const list = lists[mode]
  const inParts = mode === 'furocoumarins', highestContent = inParts ? 1_000_000 : 100
  const unit = inParts ? 'ppm' : '%'
  const planned = parsePercent(values.planned), limit = mode === 'phototoxic' ? 1 : parsePositive(values[mode], highestContent)

  const rows = list.rows.map(row => {
    const share = parsePercent(row.first)
    const second = mode === 'phototoxic' ? parsePercent(row.second) : inRange(parseNumber(row.second), highestContent)
    // A name alone counts. Leaving that material out would raise the highest strength.
    return { share, second, used: !!(row.name.trim() || row.first.trim() || row.second.trim()) }
  })
  const used = rows.filter(row => row.used)
  const complete = used.flatMap(({ share, second }) => share && second !== undefined && !Number.isNaN(second) ? [{ share, content: second, limit: second }] : [])
  const shares = complete.reduce((sum, row) => sum + row.share, 0)
  const highestTyped = inParts ? '1000000 ppm' : '100%'
  const wrong = firstWrong([[limit, mode === 'phototoxic' ? '' : values[mode], highestTyped], [planned, values.planned, '100%'],
    ...rows.flatMap((row, i): Typed[] => [[row.share, list.rows[i].first, '100%'], [row.second, list.rows[i].second, highestTyped]])])
  const over = above(shares, 100)
  const ready = !wrong && !over && complete.length > 0 && complete.length === used.length
  // The amounts need no limit. Only the highest strength does.
  const substance = ready && mode !== 'phototoxic' ? substanceLimit(complete, limit ?? 0) : undefined
  const highest = !ready || !limit ? undefined : substance ? substance.highest : phototoxicLimit(complete)
  const content = (value: number) => inParts ? <Amount unit="ppm">{formatSmall(value)}</Amount> : <bdi dir="ltr">{formatSmall(value)}%</bdi>

  return <Tool title={i18n.t('IFRA limits')} question={i18n.t('What does the limit cover?')} mode={mode} onMode={setMode}
    modes={{ substance: i18n.t('One substance'), phototoxic: i18n.t('Phototoxic oils'), furocoumarins: i18n.t('Furocoumarins') }}
    fields={<>
      {mode !== 'phototoxic' && <Box {...box(mode)} label={i18n.t('Limit from the supplier')} invalid={wrongNumber(limit)} suffix={unit} />}
      <Box {...box('planned')} label={i18n.t('Perfume strength you plan')} invalid={wrongNumber(planned)} suffix="%" />
      <p className="calc-help">{i18n.t('Use the limit for your product type. The IFRA certificate from your supplier lists it.')}</p>
    </>}
    rows={<RowList key={mode} list={list} prefix={`calc-${mode}`} placeholder={i => i18n.t('Material {number}', { number: i + 1 })} cells={(row, i) => <>
      <Box id={`calc-${mode}-${row.id}-first`} className="calc-cell" label={i18n.t('Share of the oils')} suffix="%" value={row.first} onValue={first => list.change(row.id, { first })} invalid={wrongNumber(rows[i].share)} missing={rows[i].used && rows[i].share === undefined} />
      <Box id={`calc-${mode}-${row.id}-second`} className="calc-cell" suffix={unit} value={row.second} onValue={second => list.change(row.id, { second })} invalid={wrongNumber(rows[i].second)} missing={rows[i].used && rows[i].second === undefined}
        label={mode === 'substance' ? i18n.t('Substance in it') : mode === 'phototoxic' ? i18n.t('Its limit') : i18n.t('Furocoumarins in it')} />
    </>} />}
    problem={wrong ? rangeText(wrong[2], wrong[1])
      : over && i18n.t('The shares add up to {total}. Bring them to {limit} or less.', { total: overText(shares), limit: ltr('100%') })}
    answer={<Answers warning={highest !== undefined && !!planned && above(planned, highest) && i18n.t('The strength you plan is above this limit.')}
      items={!ready ? undefined : [
        highest !== undefined && [i18n.t('Highest perfume strength'), <bdi>{highestText(highest)}</bdi>, true],
        !!substance && [i18n.t('Total in the oils'), content(substance.inFormula)],
        !!substance && !!planned && [i18n.t('In the perfume at {strength}', { strength: exactPercent(planned) }), content(substance.inFormula * planned / 100)],
      ]} />}
    note={i18n.t('This is arithmetic, not a safety approval.')}>
    <details className="calc-more">
      <summary>{i18n.t('IFRA categories for attar and bakhoor')}</summary>
      <div>
        <table className="calc-plain">
          <thead><tr><th scope="col">{i18n.t('Use')}</th><th scope="col">{i18n.t('Category')}</th></tr></thead>
          <tbody>{[[i18n.t('Perfume for skin'), '4'], [i18n.t('Body oil'), '5A'], [i18n.t('Intimate areas'), '8'], [i18n.t('Fabric spray'), '10A'], [i18n.t('Reed diffuser'), '10A'], [i18n.t('Incense'), '12']]
            .map(([use, category]) => <tr key={use}><td>{use}</td><td><bdi>{category}</bdi></td></tr>)}</tbody>
        </table>
        <p>{i18n.t('From the guidance for IFRA Amendment 51. Check the latest version before you rely on it.')}</p>
      </div>
    </details>
  </Tool>
}
