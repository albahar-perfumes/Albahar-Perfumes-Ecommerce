import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import { useLingui } from '@lingui/react'
import { useLocale } from '../../contexts/LocaleContext'
import { formatWeight, highestAmount, parseNumber, roundDown, tooManyDigits } from '../../lib/calculator'
import { Button } from '../Button'
import { ShopIcon } from '../shop/ShopIcon'
import { aboutVolume, Both, Box, changeThenFocus, ColumnWeight, exactPercent, highestText, ltr, Money, NameBox, named, overText, Percent, percentText, solventNames, UnitSelect, useRangeText, Weight, weightColumn, weightText } from './fields'
import { blankRow, exampleDraft, isBlank, limits, parseAmount, pinPack, pinPacks, readDraft, settlePack, solve, suggestDilution, tooSmall, typePack, typeStrength, type Draft, type DraftRow } from './formulaDraft'
import { PrintSheet, WeighingScreen, type Pour } from './Weighing'

type Column = 'name' | 'amount' | 'strength' | 'batchStrength' | 'pack' | 'price'
const cellId = (row: number, column: Column) => `calc-row-${row}-${column}`

const formulaKey = 'perfume-calculator:v1'
function storedFormula() {
  try { return localStorage.getItem(formulaKey) } catch { return null }
}
function parseFormula(raw: string | null) {
  try { return readDraft(raw === null ? exampleDraft : JSON.parse(raw)) } catch { return readDraft(exampleDraft) }
}
function subscribeFormula(refresh: () => void) {
  // Events can arrive late. Read the current value instead of replaying the payload.
  function onStorage(event: StorageEvent) {
    if (event.key === formulaKey || event.key === null) refresh()
  }
  window.addEventListener('storage', onStorage)
  return () => window.removeEventListener('storage', onStorage)
}

interface UndoStep {
  /** Read when it is shown, because the shopper can switch the language after the step. */
  text: (draft: Draft) => string
  restore: (draft: Draft) => Draft
  /** False while the formula on the page does not show what the step changed. */
  applies?: (draft: Draft) => boolean
  /** The boxes it filled. The step ends once the maker types in one of them. */
  filled?: { id: number; boxes: readonly ('amount' | 'strength' | 'batchStrength')[] }
  /** It replaces the whole formula, so undoing it can be undone too. */
  swaps?: true
}

export function FormulaTool({ active }: { active: boolean }) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const rangeText = useRangeText()
  const raw = useSyncExternalStore(subscribeFormula, storedFormula)
  const [saved, setSaved] = useState(() => ({ raw, draft: parseFormula(raw) }))
  const { draft } = saved
  const solved = useMemo(() => solve(draft), [draft])
  const { result, bottles, percent, oilOnly, twoStrengths, usesSolvent, wrong, problem, priced } = solved

  // Narrow screens show the amounts or the prices of each row. Wide ones show both.
  const [view, setView] = useState<'amounts' | 'prices'>('amounts')
  const [weighing, setWeighing] = useState(false)
  // The browser's Back button can open another tool under the weighing screen.
  if (weighing && (!active || !result)) setWeighing(false)
  // Poured marks outlive the weighing screen, each until its own material or weight changes.
  const [poured, setPoured] = useState<string[]>([])
  const [moreOpen, setMoreOpen] = useState(draft.twoStrengths || draft.oilDensity !== exampleDraft.oilDensity)
  const [steps, setSteps] = useState<UndoStep[]>([])
  function receive(latest: string | null) {
    const incoming = parseFormula(latest)
    setSaved({ raw: latest, draft: incoming })
    setSteps([])
    // A new formula can have the same solvent weight.
    if (!incoming.rows.some(row => draft.rows.some(old => old.id === row.id))) setPoured([])
    return incoming
  }
  if (raw !== saved.raw) receive(raw)
  const undoAt = steps.findLastIndex(step => !step.applies || step.applies(draft))

  // An input can beat the storage event. Apply field edits to the latest formula,
  // but never apply a replacement or undo calculated from a different formula.
  function latestDraft() {
    const latest = storedFormula()
    return latest === raw ? draft : receive(latest)
  }
  function save(next: Draft) {
    let json: string | null = JSON.stringify(next)
    try { localStorage.setItem(formulaKey, json) } catch {
      // Keep editing in memory when storage is blocked or full.
      json = storedFormula()
    }
    setSaved({ raw: json, draft: readDraft(next) })
  }
  const change = (part: Partial<Omit<Draft, 'rows'>>) => save({ ...latestDraft(), ...part })
  const withRow = (current: Draft, id: number, part: Partial<DraftRow>) => ({ ...current, rows: current.rows.map(row => row.id === id ? { ...row, ...part } : row) })
  function changeRow(row: DraftRow, edit: Partial<DraftRow> | ((current: Draft, target: DraftRow) => DraftRow)) {
    const current = latestDraft()
    const target = current.rows.find(other => other.id === row.id)
    if (!target) return
    const next = typeof edit === 'function' ? edit(current, target) : { ...target, ...edit }
    save(withRow(current, row.id, next))
    if (current === draft) setSteps(steps.filter(({ filled }) => filled?.id !== row.id || filled.boxes.every(box => next[box] === row[box])))
  }
  const starts = useRef(false)
  function changeStrength(row: DraftRow, part: Parameters<typeof typeStrength>[2]) {
    changeRow(row, (current, target) => typeStrength(current, target, part, starts.current))
    starts.current = false
  }
  const changePack = (row: DraftRow, part: Parameters<typeof typePack>[2]) => changeRow(row, (current, target) => typePack(current, target, part))
  const samples = () => ({ patchouli: i18n.t('Patchouli oil'), rose: i18n.t('Rose oil'), sandalwood: i18n.t('Sandalwood oil') })
  const unnamed = (i: number) => i18n.t('Material {number}', { number: i + 1 })
  const typedName = (row: DraftRow) => row.sample ? samples()[row.sample] : row.name
  const nameOf = (row: DraftRow, i: number) => typedName(row).trim() || unnamed(i)
  const solvent = draft.solvent === 'other' ? i18n.t('Other solvent') : solventNames()[draft.solvent]
  const forBottles = i18n.t('{count, plural, one {for one bottle} other {for {number} bottles}}', { count: bottles, number: ltr(bottles) })

  function addRow() {
    const current = latestDraft()
    changeThenFocus(() => {
      save({ ...current, rows: [...current.rows, blankRow()] })
      setView('amounts')
    }, cellId(current.rows.length, 'name'))
  }
  function removeRow(row: DraftRow) {
    const current = latestDraft()
    const i = current.rows.findIndex(other => other.id === row.id)
    if (i < 0 || (current !== draft && JSON.stringify(current.rows[i]) !== JSON.stringify(row))) return
    const removed = pinPack(current, row)
    const rows = current.rows.toSpliced(i, 1)
    changeThenFocus(() => {
      save({ ...current, rows: rows.length ? rows : [blankRow()] })
      // Earlier steps count on the position of each row, so an empty one is a step too. The last empty row stays.
      if (rows.length || !isBlank(row)) setSteps(previous => [...previous, {
        text: () => i18n.t('Removed {name}.', { name: named(nameOf(row, i)) }),
        restore: now => ({ ...now, rows: !rows.length && now.rows.every(isBlank) ? [removed] : now.rows.toSpliced(i, 0, removed) }),
      }])
    }, 'calc-add')
  }
  /** Keeps the bottle and the settings. The prices of the last formula go. */
  function startAgain() {
    if (latestDraft() !== draft) return
    changeThenFocus(() => {
      save({ ...draft, solventPrice: '', rows: [blankRow()] })
      // The solvent can weigh the same in the next formula.
      setPoured([])
      setView('amounts')
      // A second press finds nothing to keep.
      if (draft.solventPrice || !draft.rows.every(isBlank)) setSteps([...steps, { text: () => i18n.t('Started a new formula.'), restore: () => draft, swaps: true }])
    }, cellId(0, 'name'))
  }
  function diluteRow(i: number, { strength, change: diluted }: NonNullable<ReturnType<typeof suggestDilution>>) {
    if (latestDraft() !== draft) return
    const row = draft.rows[i], { id } = row
    // With two strengths, the amount and strength of the trial are not part of the swap.
    const before: Partial<DraftRow> = twoStrengths ? { batchStrength: row.batchStrength } : { amount: row.amount, strength: row.strength }
    const boxes = twoStrengths ? ['batchStrength'] as const : ['amount', 'strength'] as const
    changeThenFocus(() => {
      save(withRow(draft, id, diluted))
      setView('amounts')
      setSteps([...steps, {
        text: now => {
          const at = now.rows.findIndex(other => other.id === id)
          return i18n.t('{name} is now a {strength} dilution.', { name: named(nameOf(now.rows[at], at)), strength: percentText(strength) })
        },
        restore: now => ({ ...now, rows: pinPacks(now).rows.map(other => other.id === id ? { ...other, ...before } : other) }),
        // The batch strength shows only with two strengths.
        applies: now => now.rows.some(other => other.id === id) && (!twoStrengths || (now.twoStrengths && now.amounts === 'parts')),
        filled: { id, boxes },
      }])
    }, cellId(i, twoStrengths ? 'batchStrength' : 'strength'))
  }
  /** Enter goes from a name to its amount, then down the column, and adds a row after the last full one. */
  function onKeyDown(event: KeyboardEvent) {
    const cell = event.key === 'Enter' && !event.nativeEvent.isComposing && event.target instanceof HTMLInputElement
      && event.target.id.match(/^calc-row-(\d+)-(\w+)$/)
    if (!cell) return
    const row = Number(cell[1])
    const amountShown = document.getElementById(cellId(row, 'amount'))?.offsetParent
    const next = cell[2] === 'name' && amountShown ? cellId(row, 'amount') : `calc-row-${row + 1}-${cell[2]}`
    const target = document.getElementById(next)
    // After the last price, or an empty row, the page moves on to the next box.
    if (!target && (cell[2] === 'pack' || cell[2] === 'price' || !draft.rows[row].amount.trim())) return
    // The next box can be hidden in this view. The page then finds the next one that is not.
    if (target && !target.offsetParent) return
    event.preventDefault()
    if (target) target.focus()
    else addRow()
  }

  const batch = (result?.batch ?? 0) * bottles
  const { long, style } = weightColumn(result ? [...result.lines.map(line => line.weight * bottles), result.solvent * bottles, batch] : [])
  const solventNeedsPrice = !!result && priced && result.solventCost === undefined
  const needPrice = priced ? draft.rows.flatMap((row, i) => solved.rows[i].line && solved.rows[i].line?.cost === undefined ? [{ row, i }] : []) : []
  const list = (items: string[]) => items.map(named).join(locale === 'ar' ? '، ' : ', ')
  const names = list([...needPrice.map(({ row, i }) => nameOf(row, i)), ...solventNeedsPrice ? [solvent] : []])

  /** The price and size are there, but not for a pack that is known to suit the material. */
  const packUnclear = (i: number) => solved.rows[i].priced.size && solved.rows[i].priced.price
  const toPack = !!needPrice[0] && packUnclear(needPrice[0].i)
  const packNames = needPrice.filter(({ i }) => packUnclear(i)).length
  const noAmount = draft.rows.flatMap((row, i) => solved.rows[i].problem === 'missing' ? [{ row, i }] : [])

  function goTo(next: typeof view, id: string) {
    changeThenFocus(() => setView(next), id, 'center')
  }
  function fixPrice() {
    const first = needPrice[0]
    goTo('prices', !first ? 'calc-solvent-price' : toPack ? `calc-pack-strength-${first.i}` : cellId(first.i, solved.rows[first.i].priced.size ? 'price' : 'pack'))
  }

  const solventSmall = !!result?.solvent && tooSmall(result.solvent * bottles)
  const pours: Pour[] = result ? [
    ...draft.rows.flatMap((row, i) => {
      const { line, strength } = solved.rows[i]
      return line ? [{ id: JSON.stringify([row.id, row.sample, row.name, strength, formatWeight(line.weight * bottles)]), name: nameOf(row, i), detail: exactPercent(strength ?? 100), weight: line.weight * bottles, small: tooSmall(line.weight * bottles) }] : []
    }),
    ...result.solvent ? [{ id: JSON.stringify([draft.solvent, formatWeight(result.solvent * bottles)]), name: solvent, detail: aboutVolume(result.solventMl * bottles), weight: result.solvent * bottles, small: solventSmall }] : [],
  ] : []
  // A half-typed formula has no list to compare with.
  if (result && poured.some(id => !pours.some(pour => pour.id === id))) setPoured(poured.filter(id => pours.some(pour => pour.id === id)))
  const summary = result && [
    `${ltr(solved.size)} ${i18n.t(draft.unit)}`,
    i18n.t('{strength} oil', { strength: percentText(result.concentration) }),
    forBottles,
  ].join(locale === 'ar' ? '، ' : ', ')

  const estimate = draft.unit === 'ml' && result && (oilOnly || result.concentration === 100
    ? i18n.t('These weights are estimates. They depend on the density of the oil.')
    : i18n.t('These weights are estimates. They depend on the densities of the oil and the solvent.'))
  const spoken = result && i18n.t('Total weight {weight}.', { weight: weightText(batch) })
  const [announced, setAnnounced] = useState('')
  // Screen readers hear the total after a pause, not after every key.
  useEffect(() => {
    const timer = setTimeout(() => setAnnounced(spoken ?? ''), 1000)
    return () => clearTimeout(timer)
  }, [spoken])

  const presets = [[10, i18n.t('EDT')], [18, i18n.t('EDP')], [25, i18n.t('Extrait')]] as const
  const noPrice = (i?: number) => <em>{(i === undefined ? solved.unreadableSolventPrice : solved.rows[i].unreadable.pack || solved.rows[i].unreadable.price) ? i18n.t('Check the price')
    : i !== undefined && packUnclear(i) ? i18n.t('Check the pack strength')
    : i !== undefined && solved.rows[i].priced.price ? i18n.t('Pack size missing') : i18n.t('Price missing')}</em>
  const solventNote = solved.unreadableSolventPrice ? !Number.isNaN(parseNumber(draft.solventPrice)) || tooManyDigits(draft.solventPrice) ? rangeText(highestAmount, draft.solventPrice) : i18n.t('Type the price as a plain number such as {whole} or {decimal}, without a mark between thousands.', { whole: ltr(1000), decimal: ltr('1.250') })
    : solventSmall ? i18n.t('Too small for a {scale} g scale. Make a larger batch.', { scale: ltr('0.01') }) : undefined
  const wrongBox = ([['size', limits.size], ['bottles', limits.bottles], ['concentration', '100%'], ['otherDensity', limits.density], ['oilDensity', limits.density]] as const).find(([field]) => wrong.has(field))

  return <>
    <div className="calc-setup">
      <Box id="calc-size" className="calc-size" label={i18n.t('Bottle size')} value={draft.size} onValue={size => change({ size })} invalid={wrong.has('size')}
        suffix={<UnitSelect label={i18n.t('Size unit')} value={draft.unit} onValue={unit => change({ unit })} />} />
      <Box id="calc-bottles" className="calc-count" label={i18n.t('Bottles')} value={draft.bottles} onValue={value => change({ bottles: value })} invalid={wrong.has('bottles')} />
      <div className="calc-box calc-mode">
        <label htmlFor="calc-amounts">{i18n.t('Amounts in')}</label>
        <div className="calc-box-in">
          <select id="calc-amounts" value={draft.amounts} onChange={event => save({ ...pinPacks(latestDraft()), amounts: event.target.value === 'percent' ? 'percent' : 'parts' })}>
            <option value="parts">{i18n.t('Parts or grams')}</option>
            <option value="percent">{i18n.t('% of perfume')}</option>
          </select>
        </div>
      </div>
      {percent ? <p className="calc-conc-now">{i18n.t('Perfume strength from your percentages')} {result && <strong><Percent value={result.concentration} /></strong>}</p>
        : <div className="calc-conc">
          <Box id="calc-concentration" className={oilOnly ? 'calc-off' : ''} label={i18n.t('Perfume strength')} value={draft.concentration} suffix="%"
            onValue={concentration => change({ concentration, oilOnly: false })} invalid={wrong.has('concentration')} />
          <div className="calc-presets" role="group" aria-label={i18n.t('Perfume strength')}>
            {presets.map(([strength, name]) => <button key={strength} type="button" aria-pressed={!oilOnly && parseNumber(draft.concentration) === strength}
              onClick={() => change({ concentration: String(strength), oilOnly: false })}><span>{name}</span> <bdi dir="ltr">{strength}%</bdi></button>)}
            <button type="button" aria-pressed={oilOnly} onClick={() => change({ oilOnly: !oilOnly })}>{i18n.t('Oil only')}</button>
          </div>
        </div>}
    </div>

    <div className="calc-alert" role="alert">
      {wrongBox ? <><p>{wrongBox[0] === 'bottles' ? i18n.t('Bottles must be a whole number from {low} to {high}.', { low: ltr(1), high: ltr(limits.bottles) }) : rangeText(wrongBox[1], draft[wrongBox[0]])}</p>
        {/* This box can be far below, in settings that are closed. */}
        {wrongBox[0] === 'oilDensity' && <button type="button" onClick={() => changeThenFocus(() => setMoreOpen(true), 'calc-oil-density', 'center')}>{i18n.t('Go to the oil density')}</button>}</>
        : problem?.problem === 'weak' ? <>
          <p>{i18n.t('These materials cannot reach {wanted}. The highest strength for this formula is {highest}.', { wanted: exactPercent(parseNumber(draft.concentration) ?? 0), highest: highestText(problem.highest) })}</p>
          {roundDown(problem.highest) > 0 && <button type="button" onClick={() => changeThenFocus(() => change({ concentration: String(roundDown(problem.highest)) }), 'calc-concentration')}>{i18n.t('Use {strength}', { strength: highestText(problem.highest) })}</button>}
        </>
          : problem?.problem === 'over' ? <p>{i18n.t('The percentages add up to {total}. Bring them to {limit} or less.', { total: overText(problem.percentages), limit: ltr('100%') })}</p>
            : null}
    </div>

    <div className="calc-sheet" style={style} data-view={view} data-two={twoStrengths} onKeyDown={onKeyDown} onFocus={event => {
      starts.current = /^calc-row-\d+-(strength|batchStrength)$/.test(event.target.id)
    }}>
      <div className="calc-line calc-head">
        <div className="calc-cells">
          <div className="calc-views" role="group" aria-label={i18n.t('Show in the rows')}>
            <button type="button" aria-pressed={view === 'amounts'} onClick={() => setView('amounts')}>{i18n.t('Amounts')}</button>
            <button type="button" aria-pressed={view === 'prices'} onClick={() => setView('prices')}>{i18n.t('Prices')}</button>
          </div>
          <span className="calc-column" aria-hidden="true">{i18n.t('Material')}</span>
          <span className="calc-column" aria-hidden="true">{percent ? i18n.t('Percentage') : i18n.t('Amount')}</span>
          <span className="calc-column" aria-hidden="true">{twoStrengths ? i18n.t('Trial strength') : i18n.t('Strength')}</span>
          {twoStrengths && <span className="calc-column" aria-hidden="true">{i18n.t('Batch strength')}</span>}
          <span className="calc-column" aria-hidden="true">{i18n.t('Pack size')}</span>
          <span className="calc-column" aria-hidden="true">{i18n.t('Pack price')}</span>
        </div>
        <div className="calc-out"><strong className="calc-weight">{i18n.t('Weight')}</strong><strong className="calc-cost">{i18n.t('Cost')}</strong><small>{forBottles}</small></div>
      </div>

      {draft.rows.map((row, i) => {
        const { line, problem: rowProblem, priced: has, unreadable, packs, asksPack } = solved.rows[i]
        const small = line && tooSmall(line.weight * bottles)
        const dilution = small && suggestDilution(draft, i, solved)
        const typedAmount = parseAmount(draft, row) ?? 0
        const wrongPack = unreadable.pack ? row.pack : unreadable.price ? row.price : undefined
        const tooSmallText = i18n.t('Too small for a {scale} g scale.', { scale: ltr('0.01') })
        const note = rowProblem === 'missing' ? undefined
          : rowProblem === 'amount' ? percent || tooManyDigits(row.amount) ? rangeText('100%', row.amount) : !Number.isNaN(typedAmount) ? rangeText(highestAmount, typedAmount) : i18n.t('Type the amount as a number such as {example} or {sum}, without a mark between thousands.', { example: ltr('2.5'), sum: ltr('1+0.5') })
          : rowProblem ? rangeText('100%', row[rowProblem] ?? row.strength)
            : wrongPack !== undefined ? `${!Number.isNaN(parseNumber(wrongPack)) || tooManyDigits(wrongPack) ? rangeText(highestAmount, wrongPack) : i18n.t('Type the pack size and price as plain numbers such as {whole} or {decimal}, without a mark between thousands.', { whole: ltr(1000), decimal: ltr('1.250') })}${small ? ` ${tooSmallText}` : ''}`
            : small && asksPack ? tooSmallText
            : small ? dilution
              ? i18n.t('Too small for a {scale} g scale. As a {strength} dilution it weighs {weight}.', { scale: ltr('0.01'), strength: percentText(dilution.strength), weight: weightText(dilution.weight) })
              : i18n.t('Too small for a {scale} g scale. Make a larger batch.', { scale: ltr('0.01') })
              : i === 0 && !solved.rows.some(other => other.input || (other.problem && other.problem !== 'missing')) ? i18n.t('Type a material and its amount. Weigh each addition, because drops differ in size.') : undefined
        const batchStrength = solved.rows[i].input?.batchStrength
        const showPack = batchStrength !== undefined && (asksPack || (packs.length > 0 && packs[0] !== batchStrength))
        const noteId = note && `calc-note-${row.id}`
        const needs = needPrice.some(need => need.i === i)
        const cell = (column: Exclude<Column, 'name' | 'batchStrength'>) => ({ id: cellId(i, column), value: row[column], onValue: (value: string) => changeRow(row, { [column]: value }) })
        return <div key={row.id} className={`calc-line${small ? ' calc-tiny' : ''}`} role="group" aria-label={nameOf(row, i)}>
          <div className="calc-cells">
            <NameBox id={cellId(i, 'name')} label={i18n.t('Material name')} placeholder={unnamed(i)} value={typedName(row)} onValue={name => changeRow(row, { name, sample: undefined })} />
            <Box {...cell('amount')} className="calc-cell calc-amount-cell" label={percent ? <Both full={i18n.t('Percentage')} short={i18n.t('Percent')} /> : i18n.t('Amount')} suffix={percent ? '%' : undefined} sum={percent ? undefined : i18n.t('Add another amount')}
              invalid={rowProblem === 'amount'} missing={rowProblem === 'missing'} describedBy={noteId} />
            <Box {...cell('strength')} onValue={strength => changeStrength(row, { strength })} className="calc-cell calc-strength" label={twoStrengths ? <Both full={i18n.t('Trial strength')} short={i18n.t('Trial')} /> : i18n.t('Strength')} suffix="%"
              invalid={rowProblem === 'strength'} describedBy={noteId} />
            {twoStrengths && <Box id={cellId(i, 'batchStrength')} className="calc-cell calc-batch" label={<Both full={i18n.t('Batch strength')} short={i18n.t('Batch')} />} suffix="%"
              value={row.batchStrength ?? row.strength} onValue={batchStrength => changeStrength(row, { batchStrength })} invalid={rowProblem === 'batchStrength'} describedBy={noteId} />}
            <Box {...cell('pack')} onValue={pack => changePack(row, { pack })} className="calc-cell calc-pack" label={i18n.t('Pack size')} missing={needs && !has.size} invalid={unreadable.pack} describedBy={noteId}
              suffix={<UnitSelect label={i18n.t('Pack unit')} value={row.packUnit} onValue={packUnit => changePack(row, { packUnit })} />} />
            <Box {...cell('price')} onValue={price => changePack(row, { price })} className="calc-cell calc-price" label={i18n.t('Pack price')} missing={needs && !has.price} invalid={unreadable.price} describedBy={noteId} suffix={i18n.t('KWD')} />
            <button type="button" className="calc-drop" aria-label={i18n.t('Remove {name}', { name: named(nameOf(row, i)) })} onClick={() => removeRow(row)}><ShopIcon name="close" /></button>
            {note && <div className="calc-note"><p id={noteId}>{note}</p>{dilution && !unreadable.pack && !unreadable.price && <button type="button" onClick={() => diluteRow(i, dilution)}>{i18n.t('Use a {strength} dilution', { strength: percentText(dilution.strength) })}</button>}</div>}
            {showPack && <div className="calc-note" role="group" aria-label={i18n.t('Pack strength')}>
              <p>{asksPack ? i18n.t('Which strength is the pack you priced?') : packs[0] > batchStrength ? i18n.t('The price is for your {strength} pack. The solvent row counts what dilutes it.', { strength: exactPercent(packs[0]) })
                : i18n.t('The price is for a {strength} pack, which is weaker than this material.', { strength: exactPercent(packs[0]) })}</p>
              {(asksPack ? packs : [batchStrength]).map((strength, at) => <button key={strength} type="button" id={at ? undefined : `calc-pack-strength-${i}`} onClick={() => changeThenFocus(() => changeRow(row, settlePack(strength)), cellId(i, view === 'prices' ? 'price' : 'strength'))}>{i18n.t('My pack is {strength}', { strength: exactPercent(strength) })}</button>)}
            </div>}
          </div>
          <div className="calc-out">
            <span className="calc-weight">{line && <ColumnWeight grams={line.weight * bottles} long={long} />}</span>
            <span className="calc-cost">{line && (line.cost !== undefined ? <Money value={line.cost * bottles} /> : priced && noPrice(i))}</span>
          </div>
        </div>
      })}

      <div className="calc-line calc-add">
        <div className="calc-cells">
          <button id="calc-add" type="button" onClick={addRow}><ShopIcon name="plus" />{i18n.t('Add a material')}</button>
          <p className="calc-undo" role="status">{undoAt >= 0 && <>{steps[undoAt].text(draft)} <button type="button" onClick={() => changeThenFocus(() => {
            const { restore, swaps } = steps[undoAt]
            if (latestDraft() !== draft) return
            save(restore(draft))
            if (swaps) setPoured([])
            // Later steps are only hidden, so they stay. After a swap they wait with the formula it replaces, behind the
            // earlier steps, so each one can still be reached.
            setSteps(swaps ? [...steps.slice(undoAt + 1), { text: () => i18n.t('Your earlier formula is back.'), restore: () => draft, swaps }, ...steps.slice(0, undoAt)] : steps.toSpliced(undoAt, 1))
          }, 'calc-add')}>{i18n.t('Undo')}</button></>}</p>
        </div>
        <div className="calc-out" />
      </div>

      {usesSolvent && <div className={`calc-line calc-solvent${solventSmall ? ' calc-tiny' : ''}`} role="group" aria-label={i18n.t('Solvent')}>
        <div className="calc-cells">
          <div className="calc-name">
            <select aria-label={i18n.t('Solvent')} value={draft.solvent} onChange={event => change({ solvent: event.target.value as Draft['solvent'] })}>
              {Object.entries(solventNames()).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              <option value="other">{i18n.t('Other solvent')}</option>
            </select>
          </div>
          {draft.solvent === 'other'
            ? <Box id="calc-other-density" className="calc-cell calc-own" label={i18n.t('Density')} value={draft.otherDensity} onValue={otherDensity => change({ otherDensity })} suffix={i18n.t('g/ml')} invalid={wrong.has('otherDensity')} />
            : <p className="calc-fills">{oilOnly ? i18n.t('For the dilutions') : i18n.t('Fills the rest')}</p>}
          <Box id="calc-solvent-price" className="calc-cell calc-litre" label={i18n.t('Price per litre')} value={draft.solventPrice} onValue={solventPrice => change({ solventPrice })} suffix={i18n.t('KWD')} missing={solventNeedsPrice} invalid={solved.unreadableSolventPrice} describedBy={solventNote && 'calc-solvent-note'} />
          {solventNote && <div className="calc-note"><p id="calc-solvent-note">{solventNote}</p></div>}
        </div>
        <div className="calc-out">
          <span className="calc-weight">{result && !oilOnly && <><ColumnWeight grams={result.solvent * bottles} long={long} /><small>{aboutVolume(result.solventMl * bottles)}</small></>}</span>
          <span className="calc-cost">{result && (result.solventCost !== undefined ? <Money value={result.solventCost * bottles} /> : priced && noPrice())}</span>
        </div>
      </div>}

      <div className="calc-line calc-sum">
        <div className="calc-cells">
          <strong>{i18n.t('Total')}</strong>
          {noAmount.length > 0 && <p><span className="calc-missing">{i18n.t('Type an amount, or 0 to leave it out: {names}.', { names: list(noAmount.map(({ row, i }) => nameOf(row, i))) })}</span> <button type="button" onClick={() => goTo('amounts', cellId(noAmount[0].i, 'amount'))}>{i18n.t('Go to the amount')}</button></p>}
          {result && <p>{!priced ? i18n.t('Add prices to see the cost')
            : result.costComplete ? <>{i18n.t('Cost per bottle')} <b><Money value={result.cost} /></b></>
              : <><span className="calc-missing">{packNames ? packNames === needPrice.length && !solventNeedsPrice ? i18n.t('The cost is incomplete. Check the pack strength: {names}.', { names }) : i18n.t('The cost is incomplete. Check: {names}.', { names }) : needPrice.length ? i18n.t('The cost is incomplete. Check the price and pack size: {names}.', { names }) : i18n.t('The cost is incomplete. Check the price: {names}.', { names })}</span> <button type="button" onClick={fixPrice}>{toPack ? i18n.t('Go to the pack strength') : i18n.t('Go to the price')}</button></>}</p>}
        </div>
        <div className="calc-out">
          <span className="calc-weight">{result && <ColumnWeight grams={batch} long={long} />}</span>
          <span className="calc-cost">{result && priced && result.costComplete && <Money value={result.cost * bottles} />}</span>
        </div>
      </div>
    </div>
    <p className="sr-only" role="status">{announced}</p>
    {result && (draft.unit === 'ml' || draft.rows.some((row, i) => row.packUnit === 'ml' && solved.rows[i].line?.cost !== undefined)) && <p className="calc-estimate">{i18n.t('Weights and costs from ml are estimates. They depend on the density.')}</p>}

    <div className="calc-actions">
      <Button type="button" className="shop-button" disabled={!result} onClick={() => setWeighing(true)}>{i18n.t('Start weighing')}</Button>
      <Button type="button" variant="secondary" className="shop-button" disabled={!result} onClick={() => window.print()}>{i18n.t('Print weighing sheet')}</Button>
      <Button type="button" variant="ghost" onClick={startAgain}>{i18n.t('New formula')}</Button>
    </div>

    <details className="calc-more" open={moreOpen} onToggle={event => setMoreOpen(event.currentTarget.open)}>
      <summary>{i18n.t('More settings')}</summary>
      <div>
        <div className="calc-density">
          <Box id="calc-oil-density" label={i18n.t('Oil density')} value={draft.oilDensity} onValue={oilDensity => change({ oilDensity })} suffix={i18n.t('g/ml')} invalid={wrong.has('oilDensity')} describedBy="calc-density-note" />
          <p id="calc-density-note">{i18n.t('Oud oils are often between {low} and {high} g/ml.', { low: ltr('0.94'), high: ltr('1.05') })}</p>
        </div>
        {!percent && <label className="calc-check"><input type="checkbox" checked={draft.twoStrengths} onChange={event => save({ ...pinPacks(latestDraft()), twoStrengths: event.target.checked })} />
          <span>{i18n.t('I test with diluted materials and make the batch at another strength')}</span></label>}
      </div>
    </details>

    {result && <section className="calc-details">
      <div className="calc-details-head"><h2>{i18n.t('Formula details')}</h2><p>{forBottles}</p></div>
      {/* The roles survive the phone layout, which turns the table into blocks. */}
      <table role="table">
        <thead role="rowgroup"><tr role="row">
          {[i18n.t('Material'), i18n.t('Weight'), i18n.t('Pure weight'), i18n.t('Share of oils'), i18n.t('Share of perfume'), ...priced ? [i18n.t('Cost')] : []].map(head => <th key={head} role="columnheader" scope="col">{head}</th>)}
        </tr></thead>
        <tbody role="rowgroup">
          {draft.rows.map((row, i) => {
            const { line } = solved.rows[i]
            return line && <tr key={row.id} role="row">
              <th role="rowheader" scope="row">{nameOf(row, i)}</th>
              <td role="cell" data-label={i18n.t('Weight')}><Weight grams={line.weight * bottles} /></td>
              <td role="cell" data-label={i18n.t('Pure weight')}><Weight grams={line.pure * bottles} /></td>
              <td role="cell" data-label={i18n.t('Of oils')}><Percent value={line.oilShare} /></td>
              <td role="cell" data-label={i18n.t('Of perfume')}><Percent value={line.finishedShare} /></td>
              {priced && <td role="cell" data-label={i18n.t('Cost')}>{line.cost !== undefined ? <Money value={line.cost * bottles} /> : noPrice(i)}</td>}
            </tr>
          })}
          {usesSolvent && <tr role="row">
            <th role="rowheader" scope="row">{solvent}</th>
            {oilOnly ? <td role="cell" className="calc-none" /> : <td role="cell" data-label={i18n.t('Weight')}><Weight grams={result.solvent * bottles} /></td>}
            <td role="cell" className="calc-none" /><td role="cell" className="calc-none" /><td role="cell" className="calc-none" />
            {priced && <td role="cell" data-label={i18n.t('Cost')}>{result.solventCost !== undefined ? <Money value={result.solventCost * bottles} /> : noPrice()}</td>}
          </tr>}
        </tbody>
      </table>
      <dl>
        <div><dt>{i18n.t('All oils together')}</dt><dd><Weight grams={result.mix * bottles} /> <small>{aboutVolume(result.mixMl * bottles)}</small></dd></div>
        <div><dt>{i18n.t('Strength of the oil mix')}</dt><dd><Percent value={result.mixStrength} /></dd></div>
        {priced && <div><dt>{result.costComplete ? i18n.t('Cost per bottle') : i18n.t('Cost per bottle so far')}</dt><dd><b><Money value={result.cost} /></b></dd></div>}
        {priced && bottles > 1 && <div><dt>{result.costComplete ? i18n.t('Cost for all bottles') : i18n.t('Cost for all bottles so far')}</dt><dd><Money value={result.cost * bottles} /></dd></div>}
      </dl>
    </section>}

    {result && summary && weighing && <WeighingScreen pours={pours} total={batch} summary={summary} estimate={estimate}
      poured={poured} onPoured={setPoured} onClose={() => setWeighing(false)} />}
    {result && summary && <PrintSheet pours={pours} total={batch} summary={summary} estimate={estimate} />}
  </>
}
