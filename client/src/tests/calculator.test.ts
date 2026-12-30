import { describe, expect, it } from 'vitest'
import { accordParts, accordSteps, alcoholForBatch, dilute, formatSmall, formatWeight, formula, parseNumber, parsePercent, parseSum, phototoxicLimit, roundDown, solvents, substanceLimit, weakenAlcohol, type Formula } from '../lib/calculator'
import { exampleDraft, readDraft, solve, suggestDilution } from '../components/calculator/formulaDraft'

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
    expect(strong.problem === 'weak' && strong.highest).toBeCloseTo(94.55, 2)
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

it('swaps a material that is too small to weigh for a dilution, and keeps the perfume and its cost', () => {
  const [oil, trace] = exampleDraft.rows
  for (const twoStrengths of [false, true]) {
    const draft = { ...exampleDraft, twoStrengths, rows: [oil, { ...trace, amount: '0.003', strength: '100' }] }
    const before = solve(draft), diluted = suggestDilution(draft, 1, before)
    const after = solve(diluted!.draft)
    expect(diluted!.strength).toBe(10)
    expect(after.rows[1].line!.weight).toBeCloseTo(before.rows[1].line!.weight * 10, 9)
    expect(after.rows[1].line!.cost).toBeCloseTo(before.rows[1].line!.cost!, 9)
    expect(after.result!.batch).toBeCloseTo(before.result!.batch, 9)
    expect(after.result!.solvent + after.result!.mix).toBeCloseTo(after.result!.batch, 9)
    const oilOnly = { ...draft, oilOnly: true }
    expect(suggestDilution(oilOnly, 1, solve(oilOnly))).toBeUndefined()
  }
})

it('keeps every row of a long saved formula', () => {
  expect(readDraft({ ...exampleDraft, rows: Array.from({ length: 250 }, () => exampleDraft.rows[0]) }).rows).toHaveLength(250)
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
})

it('adds a restricted substance and phototoxic oils up across materials', () => {
  expect(substanceLimit([{ share: 10, content: 40 }, { share: 2, content: 100 }], 0.5)).toEqual({ inFormula: 6, highest: expect.closeTo(8.3333, 3) })
  expect(substanceLimit([{ share: 10, content: 3000 }, { share: 5, content: 100 }], 5).highest).toBeCloseTo(1.6393, 3)
  expect(phototoxicLimit([{ share: 2, limit: 0.4 }, { share: 1, limit: 2 }])).toBeCloseTo(18.18, 2)
})

it('reads Arabic digits, decimal commas and trial sums, and refuses anything else', () => {
  expect(['٣٫٥', '3,5', '۰.۲', '.5', ' 7 '].map(parseNumber)).toEqual([3.5, 3.5, 0.2, 0.5, 7])
  expect(parseSum('١+0.5+٠٫٢')).toBeCloseTo(1.7, 9)
  expect(['٠٬٥', '١٬٠٠٠', '0,125', '1,000', '1,250.5'].map(parseNumber)).toEqual([NaN, NaN, 0.125, NaN, NaN])
  expect(['-1', '1.2.3', '2e3', 'abc'].map(parseNumber)).toEqual([NaN, NaN, NaN, NaN])
  expect([parseNumber(' '), parseNumber('.'), parseSum(''), parseSum('1+'), parseSum('1+x')]).toEqual([undefined, undefined, undefined, 1, NaN])
  expect([parsePercent('0'), parsePercent('100'), parsePercent('101'), parsePercent('')]).toEqual([NaN, 100, NaN, undefined])
})

it('shows small weights in full and never rounds a limit up', () => {
  expect([27.0166, 0.2921, 0.9996, 0.0001, 0].map(formatWeight)).toEqual(['27.02', '0.292', '1.00', '<0.001', '0.00'])
  expect([8.33999, 0.01239, 100].map(roundDown)).toEqual([8.33, 0.0123, 100])
  expect([0.2, 6, 0.00001].map(formatSmall)).toEqual(['0.2', '6', '<0.0001'])
})
