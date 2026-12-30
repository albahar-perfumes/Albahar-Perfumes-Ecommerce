import { formula, inRange, parseNumber, parsePercent, parsePositive, parseSum, solvents } from '../../lib/calculator'

/** The formula as typed. Numbers stay text, so half-typed values survive a reload. */
export interface Draft {
  size: string
  unit: 'ml' | 'g'
  bottles: string
  amounts: 'parts' | 'percent'
  concentration: string
  oilOnly: boolean
  solvent: keyof typeof solvents | 'other'
  otherDensity: string
  solventPrice: string
  oilDensity: string
  twoStrengths: boolean
  rows: DraftRow[]
}

export interface DraftRow {
  id: number
  /** Names a material of the opening example in the shopper's language until they type their own. */
  sample?: 'patchouli' | 'rose' | 'sandalwood'
  name: string
  amount: string
  strength: string
  /** Follows `strength` until typed. */
  batchStrength?: string
  pack: string
  packUnit: 'g' | 'ml'
  price: string
  /** The strengths that the pack can have, from when it was typed. Without them, it has the strength in use. */
  packStrengths?: number[]
  /** The strength was typed after the pack, so the pack can have that strength too. */
  askPack?: true
}

export const blankRow = (rows: DraftRow[] = []): DraftRow =>
  ({ id: Math.max(0, ...rows.map(row => row.id)) + 1, name: '', amount: '', strength: '100', pack: '', packUnit: 'g', price: '' })
export const isBlank = (row: DraftRow) => !row.sample && !row.name && !row.amount && !row.pack && !row.price
  && row.strength === '100' && row.batchStrength === undefined && row.packUnit === 'g'

export const exampleDraft: Draft = {
  size: '50', unit: 'ml', bottles: '1', amounts: 'parts', concentration: '20', oilOnly: false,
  solvent: 'ethanol', otherDensity: '', solventPrice: '8', oilDensity: '0.95', twoStrengths: false,
  rows: [
    { ...blankRow(), id: 1, sample: 'patchouli', amount: '3', pack: '100', price: '10' },
    { ...blankRow(), id: 2, sample: 'rose', amount: '2', strength: '10', pack: '25', price: '10' },
    { ...blankRow(), id: 3, sample: 'sandalwood', amount: '5', strength: '50', pack: '10', price: '5' },
  ],
}

export const limits = { size: 100_000, bottles: 10_000, density: 5 }
type SetupField = 'size' | 'bottles' | 'concentration' | 'oilDensity' | 'otherDensity'

/** The strength of the bottle used for the batch. */
const usedStrength = ({ twoStrengths, amounts }: Draft, row: DraftRow) => twoStrengths && amounts === 'parts' ? row.batchStrength ?? row.strength : row.strength

const hasPack = (row: DraftRow) => !!(row.pack.trim() || row.price.trim())

/** Every strength that the priced pack can have. The page asks when there are several, and a cost needs exactly one. */
function packChoices(draft: Draft, row: DraftRow) {
  if (!hasPack(row)) return []
  const used = parsePercent(usedStrength(draft, row))
  return [...new Set([...row.packStrengths ?? [], ...used && (row.askPack || !row.packStrengths) ? [used] : []])]
}

/** Call this before anything but typing changes the strength in use, so that a price stays with its own pack. */
export function pinPack(draft: Draft, row: DraftRow): DraftRow {
  const choices = packChoices(draft, row)
  return { ...row, packStrengths: choices.length ? choices : undefined, askPack: undefined }
}
export const pinPacks = (draft: Draft): Draft => ({ ...draft, rows: draft.rows.map(row => pinPack(draft, row)) })

/** Types a strength. The maker may be about to price another pack, so the new strength becomes a choice. */
export function typeStrength(draft: Draft, row: DraftRow, part: Pick<Partial<DraftRow>, 'strength' | 'batchStrength'>): DraftRow {
  const next = { ...row, ...part }
  if (!hasPack(row)) return { ...next, packStrengths: undefined, askPack: undefined }
  return { ...next, askPack: usedStrength(draft, next) === usedStrength(draft, row) ? row.askPack : true }
}

/** Types a pack. It can be a correction or another pack, so the strength in use becomes a choice. Emptying both boxes forgets the old pack. */
export const typePack = (draft: Draft, row: DraftRow, part: Pick<Partial<DraftRow>, 'pack' | 'packUnit' | 'price'>): DraftRow =>
  pinPack(draft, { ...row, ...part, askPack: true })

/** Reads the draft and calculates it. Weights cover one bottle. */
export function solve(draft: Draft) {
  const percent = draft.amounts === 'percent'
  const oilOnly = draft.oilOnly && !percent
  const twoStrengths = draft.twoStrengths && !percent

  const size = parsePositive(draft.size, limits.size)
  const bottles = parsePositive(draft.bottles, limits.bottles)
  const concentration = parsePercent(draft.concentration)
  const oilDensity = parsePositive(draft.oilDensity, limits.density)
  const solventDensity = draft.solvent === 'other' ? parsePositive(draft.otherDensity, limits.density) : solvents[draft.solvent]
  const wrong = new Set<SetupField>()
  if (!size) wrong.add('size')
  if (!bottles || !Number.isInteger(bottles)) wrong.add('bottles')
  if (!percent && !oilOnly && !concentration) wrong.add('concentration')
  if (!oilDensity) wrong.add('oilDensity')

  const rows = draft.rows.map(row => {
    const amount = inRange(parseSum(row.amount)), strength = parsePercent(row.strength)
    const batchStrength = parsePercent(usedStrength(draft, row)), packs = packChoices(draft, row)
    const packSize = parsePositive(row.pack), packPrice = inRange(parseNumber(row.price))
    const asksPack = packs.length > 1
    const problem = Number.isNaN(amount) ? 'amount' as const
      // A material that was started and left without an amount would silently drop out of the batch.
      : amount === undefined && (row.sample || [row.name, row.amount, row.pack, row.price].some(text => text.trim())) ? 'missing' as const
      : !amount ? undefined
        : !strength ? 'strength' as const : !batchStrength ? 'batchStrength' as const : undefined
    return {
      problem, packs, asksPack,
      priced: { size: !!packSize, price: packPrice !== undefined && !Number.isNaN(packPrice) },
      unreadable: { pack: Number.isNaN(packSize), price: Number.isNaN(packPrice) },
      // A row without an amount takes no part in the calculation.
      input: amount && strength && batchStrength
        ? { amount, strength, batchStrength, packStrength: asksPack ? undefined : packs[0], packSize: packSize || undefined, packUnit: row.packUnit, packPrice: asksPack || Number.isNaN(packPrice) ? undefined : packPrice }
        : undefined,
    }
  })
  const inputs = rows.flatMap(row => row.input ?? [])
  // An oil mix can still hold materials diluted with the solvent.
  const usesSolvent = !oilOnly || inputs.some(({ packStrength, batchStrength }) => packStrength && packStrength > batchStrength)
  if (usesSolvent && !solventDensity) wrong.add('otherDensity')
  const solventPrice = inRange(parseNumber(draft.solventPrice))
  const blocked = rows.some(row => row.problem) || !inputs.length
  const answer = blocked || wrong.size || !size || !bottles || !oilDensity ? undefined : formula({
    mode: percent ? 'percent' : oilOnly ? 'oil' : 'parts',
    rows: inputs, size, unit: draft.unit, concentration: concentration ?? 0, oilDensity, solventDensity: solventDensity || 1,
    solventPrice: Number.isNaN(solventPrice) ? undefined : solventPrice,
  })
  const ok = answer && !answer.problem ? answer : undefined
  let next = 0
  return {
    wrong, percent, oilOnly, twoStrengths, usesSolvent,
    size: size || 0,
    bottles: wrong.has('bottles') ? 1 : bottles || 1,
    problem: answer?.problem ? answer : undefined,
    result: ok,
    rows: rows.map(row => ({ ...row, strength: row.input?.batchStrength, line: row.input && ok?.lines[next++] })),
    unreadableSolventPrice: Number.isNaN(solventPrice),
    /** Nobody asked for a cost until something about a price is typed. */
    priced: (usesSolvent && !!draft.solventPrice.trim()) || draft.rows.some((row, i) => rows[i].input && hasPack(row)),
  }
}

/** A 0.01 g scale cannot weigh less than 0.02 g reliably. The margin allows for floating-point arithmetic. */
export const tooSmall = (grams: number) => grams < 0.02 - 1e-9

/**
 * One material as a 10% or 1% dilution, which weighs enough for the scale. The perfume and its cost stay the same.
 * Undefined when the formula has no solvent to give up for it.
 */
export function suggestDilution(draft: Draft, i: number, { rows, bottles, oilOnly, twoStrengths }: ReturnType<typeof solve>) {
  const { input, line, asksPack } = rows[i]
  if (!input || !line || oilOnly || asksPack) return
  const strength = [10, 1].find(option => option < input.batchStrength && !tooSmall(line.pure * bottles * 100 / option))
  if (!strength) return
  const change: Partial<DraftRow> = {
    ...twoStrengths ? { batchStrength: String(strength) }
      : { amount: String(Number((input.amount * input.batchStrength / strength).toFixed(9))), strength: String(strength) },
    packStrengths: pinPack(draft, draft.rows[i]).packStrengths, askPack: undefined,
  }
  const { result } = solve({ ...draft, rows: draft.rows.map((row, at) => at === i ? { ...row, ...change } : row) })
  // The dilution must not leave a pour of solvent that is too small instead.
  if (!result || (result.solvent && tooSmall(result.solvent * bottles))) return
  return { strength, weight: line.pure * bottles * 100 / strength, change }
}

const text = (value: unknown, fallback: string) => typeof value === 'string' ? value : fallback
const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined

/** Reads the formula saved on this device. Anything missing or damaged falls back to the example. */
export function readDraft(value: unknown): Draft {
  const saved = record(value)
  if (!saved || !Array.isArray(saved.rows)) return exampleDraft
  const rows = saved.rows.flatMap((item, i): DraftRow[] => {
    const row = record(item)
    return row ? [{
      id: i + 1,
      sample: exampleDraft.rows.find(example => example.sample === row.sample)?.sample,
      name: text(row.name, ''), amount: text(row.amount, ''), strength: text(row.strength, '100'),
      batchStrength: typeof row.batchStrength === 'string' ? row.batchStrength : undefined,
      pack: text(row.pack, ''), packUnit: row.packUnit === 'ml' ? 'ml' : 'g', price: text(row.price, ''),
      packStrengths: Array.isArray(row.packStrengths) ? row.packStrengths.filter((strength): strength is number => typeof strength === 'number' && strength > 0 && strength <= 100) : undefined,
      askPack: row.askPack === true ? true : undefined,
    }] : []
  })
  const solvent = saved.solvent
  return {
    size: text(saved.size, exampleDraft.size), unit: saved.unit === 'g' ? 'g' : 'ml', bottles: text(saved.bottles, '1'),
    amounts: saved.amounts === 'percent' ? 'percent' : 'parts', concentration: text(saved.concentration, '20'), oilOnly: saved.oilOnly === true,
    solvent: solvent === 'dpg' || solvent === 'ipm' || solvent === 'tec' || solvent === 'other' ? solvent : 'ethanol',
    otherDensity: text(saved.otherDensity, ''), solventPrice: text(saved.solventPrice, ''), oilDensity: text(saved.oilDensity, '0.95'),
    twoStrengths: saved.twoStrengths === true, rows: rows.length ? rows : [blankRow()],
  }
}
