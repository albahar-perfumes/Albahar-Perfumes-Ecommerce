import { describe, expect, it } from 'vitest'
import { above, aboveHundred, accordParts, accordSteps, alcoholForBatch, dilute, exact, formatPercent, formatSmall, formatVolume, formatWeight, formula, parseNumber, parsePercent, parseSum, phototoxicLimit, roundDown, solvents, substanceLimit, tooManyDigits, weakenAlcohol, type Formula } from '../lib/calculator'
import { blankRow, exampleDraft, isBlank, pinPacks, readDraft, settlePack, solve, suggestDilution, tooSmall, typePack, typeStrength, type Draft, type DraftRow } from '../components/calculator/formulaDraft'

const row = (amount: number, strength = 100, more: Partial<Formula['rows'][number]> = {}) => ({ amount, strength, packUnit: 'g' as const, ...more })
const base: Formula = { mode: 'parts', rows: [], size: 50, unit: 'ml', concentration: 20, oilDensity: 0.95, solventDensity: solvents.ethanol }
function solved(input: Partial<Formula>) {
  const result = formula({ ...base, ...input })
  if (result.problem) throw new Error(result.problem)
  return result
}
const near = (actual: number[], expected: number[]) => expected.forEach((value, i) => expect(actual[i]).toBeCloseTo(value, 2))

describe('formula', () => {
  const rows = [row(3, 100, { packSize: 10, packPrice: 1 }), row(2, 10, { packSize: 10, packPrice: 4 }), row(5, 50, { packSize: 10, packPrice: 5 })]

  it('weighs diluted materials for the pure oil inside them and prices them as bought', () => {
    const result = solved({ rows, solventPrice: 8 })
    near([result.batch, result.solvent, result.solventMl, result.mixMl], [41.62, 27.02, 33.46, 16.54])
    near(result.lines.map(line => line.weight), [4.38, 2.92, 7.3])
    near(result.lines.map(line => line.oilShare), [52.63, 3.51, 43.86])
    expect(result.cost).toBeCloseTo(5.525, 3)
    expect(result.costComplete).toBe(true)
  })

  it('marks the cost incomplete instead of counting a missing price as free', () => {
    const result = solved({ rows: [rows[0], row(2, 10), rows[2]], solventPrice: 8 })
    expect(result.costComplete).toBe(false)
    expect(result.lines[1].cost).toBeUndefined()
    expect(solved({ rows }).costComplete).toBe(false)
  })

  it('converts a pack sold by volume with the oil density', () => {
    expect(solved({ rows: [row(1, 100, { packSize: 15, packUnit: 'ml', packPrice: 5 })], mode: 'oil', size: 14.25, unit: 'g' }).cost).toBeCloseTo(5, 6)
  })

  it('turns a trial with diluted materials into a batch with stronger ones', () => {
    const trial = [row(1.2, 10, { batchStrength: 100 }), row(0.6, 10, { batchStrength: 100 }), row(0.1, 10, { batchStrength: 50 }), row(0.1, 1, { batchStrength: 50 })]
    const result = solved({ rows: trial, size: 15, unit: 'g' })
    near(result.lines.map(line => line.weight), [1.885, 0.942, 0.314, 0.031])
    expect(result.solvent).toBeCloseTo(11.83, 2)
    const strong = formula({ ...base, rows: trial, concentration: 95 })
    expect(strong.problem === 'weak' && roundDown(strong.highest)).toBe(94.55)
  })

  it('fills percentages of the finished perfume with solvent and rejects more than 100%', () => {
    const result = solved({ mode: 'percent', unit: 'g', size: 200, rows: [10, 5, 3, 2, 1].map(share => row(share)) })
    near(result.lines.map(line => line.weight), [20, 10, 6, 4, 2])
    expect(result.solvent).toBeCloseTo(158, 6)
    expect(formula({ ...base, mode: 'percent', rows: [row(60), row(41)] }).problem).toBe('over')
    expect(solved({ mode: 'percent', rows: [row(33.3), row(66.6), row(0.1)] }).solvent).toBeCloseTo(0, 6)
  })

  it('gives the same volumes for a batch set in grams or in millilitres', () => {
    const byVolume = solved({ rows })
    const byWeight = solved({ rows, unit: 'g', size: byVolume.batch })
    near([byWeight.mixMl, byWeight.solventMl], [byVolume.mixMl, byVolume.solventMl])
  })

  it('adds no solvent to an oil-only bottle', () => {
    const result = solved({ mode: 'oil', size: 12, rows: [row(3), row(2), row(5)] })
    near([result.batch, ...result.lines.map(line => line.weight)], [11.4, 3.42, 2.28, 5.7])
    expect(result.solvent).toBe(0)
    expect(formula(base).problem).toBe('empty')
  })
})

describe('a dilution for a material that is too small to weigh', () => {
  const musk = { ...blankRow(), id: 1, name: 'Musk', amount: '99.95', pack: '100', price: '20' }
  const rose = { ...blankRow(), id: 2, name: 'Rose', amount: '0.05', pack: '1', price: '10' }
  const batch = readDraft({ ...exampleDraft, size: '10', unit: 'g', rows: [musk, rose] })
  function dilute(draft: Draft) {
    const suggestion = suggestDilution(draft, 1, solve(draft))
    if (!suggestion) throw new Error('no dilution')
    return { ...suggestion, draft: { ...draft, rows: [draft.rows[0], { ...draft.rows[1], ...suggestion.change }] } }
  }

  it('keeps the perfume and the whole cost', () => {
    for (const twoStrengths of [false, true]) {
      const draft = { ...batch, twoStrengths }
      const before = solve(draft), { strength, draft: diluted } = dilute(draft), after = solve(diluted)
      expect(strength).toBe(1)
      expect(after.rows[1].line!.weight).toBeCloseTo(before.rows[1].line!.weight * 100, 9)
      expect(after.rows[0].line!.weight).toBeCloseTo(before.rows[0].line!.weight, 9)
      expect(after.result!.batch).toBeCloseTo(10, 9)
      expect(before.result!.cost).toBeCloseTo(0.489067, 6)
      expect(after.result!.cost).toBeCloseTo(before.result!.cost, 9)
    }
  })

  it('still needs a solvent price when the dilution uses up the solvent', () => {
    const draft = readDraft({ ...batch, size: '100', amounts: 'percent', solventPrice: '', rows: [{ ...musk, amount: '99.9' }, { ...rose, amount: '0.001' }] })
    const after = solve(dilute(draft).draft)
    expect(after.result!.solvent).toBe(0)
    expect(after.result!.costComplete).toBe(false)
  })

  it('keeps a price with the strength it was typed for', () => {
    const { draft } = dilute({ ...batch, size: '100', twoStrengths: true })
    // The rose goes back to 100%: 0.01 g at 10 KWD per gram.
    for (const part of [{ twoStrengths: false }, { amounts: 'percent' as const }]) {
      const line = solve({ ...draft, ...part, rows: [musk, { ...pinPacks(draft).rows[1], amount: part.amounts ? '0.01' : '0.05' }] }).rows[1].line!
      expect(line.weight).toBeCloseTo(0.01, 9)
      expect(line.cost).toBeCloseTo(0.1, 9)
    }
    // A 10% pack cannot price pure oil.
    const trial = readDraft({ ...batch, twoStrengths: true, rows: [musk, { ...rose, batchStrength: '10' }] })
    const weak = { ...pinPacks(trial), twoStrengths: false }
    expect(solve(weak).rows[1].line!.cost).toBeUndefined()
    expect(solve({ ...pinPacks(weak), twoStrengths: true }).rows[1].line!.cost).toBeGreaterThan(0)
  })

  it('is not needed for exactly 0.02 g', () => {
    const draft: Draft = { ...batch, size: '100', amounts: 'percent', rows: [{ ...musk, amount: '99.98' }] }
    expect(tooSmall(solve(draft).result!.solvent)).toBe(false)
    expect(tooSmall(0.0199)).toBe(true)
  })

  it('is not offered without solvent to spare', () => {
    const oilOnly = { ...batch, oilOnly: true }
    expect(suggestDilution(oilOnly, 1, solve(oilOnly))).toBeUndefined()
  })
})

describe('the strength of a priced pack', () => {
  const rose = { ...blankRow(), name: 'Rose', amount: '1', pack: '100', price: '10' }
  const batch = readDraft({ ...exampleDraft, size: '100', unit: 'g', concentration: '10', solventPrice: '0', rows: [rose] })
  const two = readDraft({ ...batch, twoStrengths: true, rows: [{ ...rose, strength: '10', batchStrength: '100' }] })
  const change = (draft: Draft, row: (row: DraftRow) => DraftRow): Draft => ({ ...draft, rows: draft.rows.map(row) })
  const strength = (text: string, box: 'strength' | 'batchStrength' = 'strength') => (draft: Draft) =>
    ['', ...text].reduce((now, _, i) => change(now, row => typeStrength(now, row, { [box]: text.slice(0, i) }, i === 0)), draft)
  const pack = (part: Parameters<typeof typePack>[2]) => (draft: Draft) => change(draft, row => typePack(draft, row, part))
  const settle = (draft: Draft) => change(draft, row => ({ ...row, ...settlePack(10) }))
  const set = (part: Partial<Draft>) => (draft: Draft): Draft => ({ ...pinPacks(draft), ...part })
  const run = (draft: Draft, ...steps: ((draft: Draft) => Draft)[]) => steps.reduce((now, step) => step(now), draft)
  const cost = (draft: Draft) => {
    const { result } = solve(draft)
    return result?.costComplete ? result.cost : undefined
  }
  const choices = (draft: Draft) => solve(draft).rows[0].packs

  // Each one leaves a pack bought at 100% beside a material used at 10%.
  const weakened: Record<string, Draft> = {
    typing: run(batch, strength('10')),
    'typing the batch strength': run({ ...batch, twoStrengths: true }, strength('10', 'batchStrength')),
    'the second strength': run(two, set({ twoStrengths: false })),
    'emptying the second strength': run(two, strength('', 'batchStrength'), set({ twoStrengths: false })),
    'the amounts setting': run(change(two, row => ({ ...row, amount: '100' })), set({ amounts: 'percent' })),
    'the dilution button': change(batch, row => ({ ...row, ...suggestDilution(batch, 0, solve(batch))!.change })),
  }

  for (const [name, draft] of Object.entries(weakened)) it(`asks about a pack edited after ${name}, and never guesses`, () => {
    for (const part of [{ price: '6' }, { pack: '50' }, { packUnit: 'ml' as const }]) {
      const edited = run(draft, pack(part))
      expect(cost(edited)).toBeUndefined()
      expect(choices(edited)).toEqual([100, 10])
      // The question stays when the strength goes back, because the pack may be the newer one.
      expect(choices(run(edited, strength('100', edited.twoStrengths ? 'batchStrength' : 'strength')))).toEqual([100, 10])
    }
    expect(cost(run(draft, pack({ price: '6' }), pack({ pack: '50' }), settle))).toBeCloseTo(12, 9)
    expect(cost(run(draft, pack({ pack: '' }), pack({ price: '' }), pack({ pack: '50' }), pack({ price: '6' })))).toBeCloseTo(12, 9)
  })

  it('needs no answer while the pack is untouched', () => {
    expect(cost(batch)).toBeCloseTo(1, 9)
    expect(cost(run(batch, strength('10'), strength('100')))).toBeCloseTo(1, 9)
    expect(cost(weakened['the dilution button'])).toBeCloseTo(1, 9)
  })

  it('keeps a pack typed beside an empty strength open until there is one', () => {
    const edited = run(two, strength('', 'batchStrength'), pack({ pack: '50' }), pack({ price: '6' }))
    for (const next of [run(edited, set({ twoStrengths: false })), run(edited, strength('10', 'batchStrength'))]) {
      expect(cost(next)).toBeUndefined()
      expect(choices(next)).toEqual([100, 10])
      expect(cost(run(next, settle))).toBeCloseTo(12, 9)
    }
    // The strength it got stays a choice when another one is typed later.
    expect(choices(run(edited, strength('10', 'batchStrength'), strength('100', 'batchStrength')))).toEqual([100, 10])
  })

  it('forgets a strength that was typed and left without touching the pack', () => {
    expect(cost(run(batch, strength('20'), set({ amounts: 'percent' }), set({ amounts: 'parts' }), strength('100')))).toBeCloseTo(1, 9)
  })

  it('asks again when the strength changes after an answer', () => {
    const settled = run(batch, strength('10'), settle)
    expect(cost(settled)).toBeCloseTo(10, 9)
    expect(choices(run(settled, strength('100')))).toEqual([10, 100])
  })

  it('asks after a strength changes beside a saved pack whose own strength is damaged', () => {
    const damaged = readDraft({ ...batch, rows: [{ ...rose, packStrengths: ['bad'] }] })
    expect(choices(run(damaged, strength('50')))).toEqual([100, 50])
  })

  it('takes no strength from a half-typed one, or from before the first price', () => {
    expect(cost(run(batch, pack({ pack: '', price: '' }), strength(''), pack({ pack: '100', price: '10' }), strength('50')))).toBeCloseTo(2, 9)
    const unpriced = { ...batch, rows: [{ ...rose, pack: '', price: '' }] }
    expect(cost(run(unpriced, strength('10'), pack({ pack: '100' }), pack({ price: '10' })))).toBeCloseTo(10, 9)
  })
})

it('gives no weights while a named material has no amount, and leaves it out at zero', () => {
  const [oil, rose] = exampleDraft.rows
  for (const amount of ['', '.', '1+']) expect(solve({ ...exampleDraft, rows: [oil, { ...rose, amount }] })).toMatchObject({ result: undefined, rows: [{}, { problem: 'missing' }] })
  expect(solve({ ...exampleDraft, amounts: 'percent', rows: [{ ...oil, amount: '1+2' }] }).rows[0].problem).toBe('amount')
  for (const strength of ['10', 'abc']) expect(solve({ ...exampleDraft, rows: [oil, { ...blankRow(), strength }] }).rows[1].problem).toBe('missing')
  expect(solve({ ...exampleDraft, rows: [oil, { ...rose, amount: '0' }, blankRow()] }).result!.lines).toHaveLength(1)
})

it('refuses numbers that are too large or too small to calculate with', () => {
  const [oil] = exampleDraft.rows
  for (const amount of ['9'.repeat(400), '9'.repeat(200), `0.${'0'.repeat(320)}1`, `0.${'0'.repeat(400)}1`]) expect(solve({ ...exampleDraft, rows: [{ ...oil, amount }] }).rows[0].problem).toBe('amount')
  expect(solve({ ...exampleDraft, rows: [{ ...oil, price: '9'.repeat(400) }] }).rows[0].unreadable.price).toBe(true)
  expect(solve({ ...exampleDraft, solventPrice: `0.${'0'.repeat(400)}1` }).unreadableSolventPrice).toBe(true)
  // Half a gram of solvent in a tonne is still there.
  expect(solve({ ...exampleDraft, size: '100000', unit: 'g', amounts: 'percent', rows: [{ ...oil, amount: '99.99999995' }] }).result!.solvent * 10_000).toBeCloseTo(0.5, 3)
  expect(formula({ ...base, rows: [row(1, 0.00000002)], concentration: 0.00000003 }).problem).toBe('weak')
})

it('counts a row as blank only while every box is untouched', () => {
  expect(isBlank(blankRow())).toBe(true)
  for (const part of [{ strength: '20' }, { batchStrength: '20' }, { packUnit: 'ml' as const }]) expect(isBlank({ ...blankRow(), ...part })).toBe(false)
})

it('dilutes from the total, the material or the solvent, and never upwards', () => {
  expect(dilute('total', 100, 20, 5)).toEqual({ material: 25, solvent: 75, total: 100 })
  expect(dilute('material', 100, 45, 10)?.solvent).toBeCloseTo(350, 6)
  expect(dilute('solvent', 4, 45, 10)?.material).toBeCloseTo(1.142857, 6)
  expect(formatWeight(dilute('material', 15, 1.1, 1.1)!.solvent)).toBe('0.00')
  expect(dilute('total', 100, 5, 20)).toBeUndefined()
  expect(dilute('solvent', 4, 10, 10)).toBeUndefined()
})

it('allows for alcohol and water shrinking when mixed', () => {
  const weak = weakenAlcohol(1000, 96, 70)
  near([weak!.waterMl, weak!.finalMl], [407.8, 1371.43])
  const batch = alcoholForBatch(100, 20, 96, 80)
  near([batch!.alcohol, batch!.water], [62.64, 17.36])
  expect(weakenAlcohol(1000, 70, 96)).toBeUndefined()
})

it('splits an accord by parts or by shares of what is left', () => {
  near(accordParts(80, [6, 4, 1])!, [43.64, 29.09, 7.27])
  near(accordSteps(80, [25, 40, 0]), [20, 24, 36])
  expect(accordSteps(1.289, [100, 40, 0]).map(formatWeight)).toEqual(['1.29', '0.00', '0.00'])
})

it('adds a restricted substance and phototoxic oils up across materials', () => {
  expect(substanceLimit([{ share: 10, content: 40 }, { share: 2, content: 100 }], 0.5)).toMatchObject({ inFormula: 6 })
  expect([
    substanceLimit([{ share: 10, content: 40 }, { share: 2, content: 100 }], 0.5).highest,
    substanceLimit([{ share: 10, content: 3000 }, { share: 5, content: 100 }], 5).highest,
    phototoxicLimit([{ share: 2, limit: 0.4 }, { share: 1, limit: 2 }]),
  ].map(roundDown)).toEqual([8.33, 1.63, 18.18])
})

it('compares with a limit exactly, just below it and right at it', () => {
  // The exact sum of these ratios is a hair over 4.
  const below = phototoxicLimit([[16.929, 9.011], [5.442, 9.013], [7.323, 9.029], [6.387, 9.041]].map(([share, limit]) => ({ share, limit })))
  expect([roundDown(below), above(25, below)]).toEqual([24.99, true])
  const at = substanceLimit(Array.from({ length: 100 }, () => ({ share: 1, content: 0.03 })), 0.003).highest
  expect([roundDown(at), above(10, at)]).toEqual([10, false])
  expect([[33.3, 66.6, 0.1], [100.00000000001]].map(aboveHundred)).toEqual([false, true])
  expect(formula({ ...base, rows: [row(1, 19.99999999999)] }).problem).toBe('weak')
  expect(formula({ ...base, rows: [row(1, 20)] }).problem).toBeUndefined()
})

it('reads Arabic digits, decimal commas and trial sums, and refuses anything else', () => {
  expect(['٣٫٥', '3,5', '۰.۲', '.5', ' 7 '].map(parseNumber)).toEqual([3.5, 3.5, 0.2, 0.5, 7])
  expect(parseSum('١+0.5+٠٫٢')).toBeCloseTo(1.7, 9)
  expect(['٠٬٥', '١٬٠٠٠', '0,125', '1,000', '1,250.5'].map(parseNumber)).toEqual([NaN, NaN, 0.125, NaN, NaN])
  expect(['-1', '1.2.3', '2e3', 'abc'].map(parseNumber)).toEqual([NaN, NaN, NaN, NaN])
  expect([' ', '.', '٫', ','].map(parseNumber)).toEqual([undefined, undefined, undefined, undefined])
  expect(['', '1+', '1+x', '1++2', '1+.+2', '+1'].map(parseSum)).toEqual([undefined, undefined, NaN, NaN, NaN, NaN])
  expect([parsePercent('0'), parsePercent('100'), parsePercent('101'), parsePercent('')]).toEqual([NaN, 100, NaN, undefined])
})

it('takes only numbers and sums that it can keep exactly', () => {
  // The computer reads the first one as 64.02, which is above it.
  const long = ['64.01999999999999', '100.000000000000001', '٠٫١٢٣٤٥٦٧٨٩٠١٢٣٤٥٦', '100000+0.0000000001']
  expect(long.map(parseSum)).toEqual([NaN, NaN, NaN, NaN])
  expect(long.map(tooManyDigits)).toEqual([true, true, true, true])
  expect(['64.0199999999999', '1.50000000000000000000', '0.000000000123456789012345', '1+x', '1+', ''].map(tooManyDigits)).toEqual([false, false, false, false, false, false])
  expect([parseSum(Array(19).fill('0.472').join('+')), parseSum(Array(28).fill('0,03').join('+')), parseSum('1000000+0.00000001')]).toEqual([8.968, 0.84, 1000000.00000001])
  // Equal parts of 10% and 30% reach exactly 20%.
  const [oil] = exampleDraft.rows, sum = Array(19).fill('0.472').join('+')
  expect(solve({ ...exampleDraft, rows: [{ ...oil, amount: '8.968', strength: '10' }, { ...oil, id: 2, amount: sum, strength: '30' }] }).result?.concentration).toBe(20)
})

it('shows small weights in full and never rounds a limit up', () => {
  expect([27.0166, 0.2921, 0.9996, 0.0001, 1e-9, 0].map(formatWeight)).toEqual(['27.02', '0.292', '1.00', '<0.001', '<0.001', '0.00'])
  expect([8.33999, 0.01239, 100, 0.29, 0.109999999995, 9.9999999999999].map(exact).map(roundDown)).toEqual([8.33, 0.0123, 100, 0.29, 0.1, 9.99])
  expect([0.2, 6, 0.00001].map(formatSmall)).toEqual(['0.2', '6', '<0.0001'])
  expect([12.5, 0.002, 0.00001, 0].map(formatPercent)).toEqual(['12.50', '0.002', '<0.0001', '0.00'])
  expect([33.46, 0.012, 0].map(formatVolume)).toEqual(['33.5', '<0.1', '0.0'])
})
