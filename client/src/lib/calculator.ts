/**
 * The arithmetic behind /calculator. Weights are in grams, volumes in millilitres and densities in g/ml at 20 °C.
 * Percentages arrive as typed, such as 20 for 20%. Nothing is rounded here.
 */

/** The computer keeps this many digits of any number exactly. It would round a longer one, perhaps past a limit. */
export const mostDigits = 15
const tooLong = (digits: string) => digits.replace(/^0+|0+$/g, '').length > mostDigits

/** A typed number with Latin digits and a decimal point. Blank text stays blank and anything unreadable is undefined. */
function decimalText(text: string) {
  const plain = text.trim().replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 15)).replaceAll('،', ',')
  // A lone decimal mark is a number still being typed.
  if (/^[.,٫]?$/.test(plain)) return ''
  // 1,000 can mean one or a thousand, so it is not guessed. 0,125 can only be a decimal. The Arabic thousands mark
  // is refused too, because it is easily typed for the decimal mark.
  if (/^[1-9]\d{0,2},\d{3}$/.test(plain)) return
  const number = plain.replace(/[٫,]/, '.')
  return /^(\d+\.?\d*|\.\d+)$/.test(number) ? number : undefined
}

/**
 * Reads a typed number, in Arabic or Latin digits. A blank box is undefined. Anything unreadable or too long is NaN.
 * A number too large or too small for the computer stays outside every range, so it never turns into zero.
 */
export function parseNumber(text: string): number | undefined {
  const number = decimalText(text)
  if (number === '') return undefined
  if (number === undefined || tooLong(number.replace('.', ''))) return NaN
  return Number(number) || (/[1-9]/.test(number) ? Number.MIN_VALUE : 0)
}

/** Trial additions can be typed as a sum, such as 1+0.5+0.2. After a plus, it is undefined until the next number is there. */
export function parseSum(text: string): number | undefined {
  const parts = text.split('+').map(parseNumber), last = parts.pop()
  if (parts.includes(undefined)) return NaN
  if (last === undefined) return undefined
  const numbers = [...parts.map(part => part ?? 0), last]
  if (!numbers.every(Number.isFinite)) return total(numbers)
  // Typed decimals add up exactly, so 0.1+0.2 is 0.3.
  const [top, bottom] = exactTotal(numbers.map(exact))
  return tooLong(String(top)) ? NaN : Number(`${top}e-${String(bottom).length - 1}`)
}
/** Whether a number, or a sum, is readable but longer than the calculator can keep. */
export const tooManyDigits = (text: string) => text.split('+').every(part => decimalText(part)) && Number.isNaN(parseSum(text))

/** Drops the trace that arithmetic leaves. */
export const tidy = (number: number) => Number(number.toPrecision(15))
/** All the digits of a number, without an exponent. */
export const plain = (number: number) => number.toLocaleString('en', { maximumFractionDigits: 20, useGrouping: false })

/** Far above any real batch, and short enough to show on a phone. */
export const highestAmount = 1_000_000
/** Far below anything that can be weighed, and large enough to divide by. */
export const lowestAmount = 1e-9
/** Zero is allowed. It leaves a material out. */
export const inRange = (number: number | undefined, highest = highestAmount) =>
  !number || (number >= lowestAmount && number <= highest) ? number : NaN

/** A blank box stays undefined. Zero is as unusable as text, so both are NaN and callers can test for truth. */
export function parsePositive(text: string, highest = highestAmount) {
  const number = parseNumber(text)
  return number === 0 ? NaN : inRange(number, highest)
}
export const parsePercent = (text: string) => parsePositive(text, 100)

/** What is left of a weight. Subtraction can leave a trace that is not there. */
const leftOver = (whole: number, part: number) => whole - part < whole * 1e-12 ? 0 : whole - part

const total = (values: number[]) => values.reduce((sum, value) => sum + value, 0)

/**
 * A fraction of whole numbers. A highest strength is one, because the computer's own rounding could lift it past
 * the limit, or put a strength that is exactly at the limit above it.
 */
export type Fraction = readonly [top: bigint, bottom: bigint]
export function exact(number: number): Fraction {
  const [digits, exponent = '0'] = String(number).split('e'), [whole, decimals = ''] = digits.split('.')
  const power = Number(exponent) - decimals.length
  return [BigInt(whole + decimals) * 10n ** BigInt(Math.max(power, 0)), 10n ** BigInt(Math.max(-power, 0))]
}
const times = ([a, b]: Fraction, [c, d]: Fraction): Fraction => [a * c, b * d]
const over = ([a, b]: Fraction, [c, d]: Fraction): Fraction => [a * d, b * c]
const exactTotal = (values: Fraction[]) => values.reduce<Fraction>(([a, b], [c, d]) => b === d ? [a + c, b] : [a * d + c * b, b * d], [0n, 1n])
const hundred = exact(100)

const passes = ([a, b]: Fraction, [c, d]: Fraction) => a * d > c * b
export const above = (strength: number, limit: Fraction) => passes(exact(strength), limit)
/** Whether typed percentages add up to more than 100. */
export const aboveHundred = (percentages: number[]) => passes(exactTotal(percentages.map(exact)), hundred)

/** The estimated weight of a filled bottle. It assumes the liquids keep their volume when mixed. */
export function bottleWeight(ml: number, concentration: number, oilDensity: number, solventDensity: number) {
  return ml * mixDensity(concentration, oilDensity, solventDensity)
}
function mixDensity(concentration: number, oilDensity: number, solventDensity: number) {
  const oil = concentration / 100
  return 1 / (oil / oilDensity + (1 - oil) / solventDensity)
}

export const solvents = { ethanol: 0.8074, dpg: 1.023, ipm: 0.853, tec: 1.137 }

export interface FormulaRow {
  amount: number
  /** The strength of the bottle that the amount was measured from. */
  strength: number
  /** The strength of the bottle used for the batch, when it differs. */
  batchStrength?: number
  packSize?: number
  packUnit: 'g' | 'ml'
  packPrice?: number
  /** The strength that was bought, when the bottle is a dilution of it. */
  packStrength?: number
}

export interface Formula {
  /** Parts of the oil mix, percentages of the finished perfume, or an oil mix without solvent. */
  mode: 'parts' | 'percent' | 'oil'
  rows: FormulaRow[]
  size: number
  unit: 'ml' | 'g'
  /** Used by parts only. The other modes derive it from the rows. */
  concentration: number
  oilDensity: number
  solventDensity: number
  /** Per litre. */
  solventPrice?: number
}

export function formula({ mode, rows, size, unit, concentration, oilDensity, solventDensity, solventPrice }: Formula) {
  const pureAmounts = rows.map(row => row.amount * row.strength / 100)
  const pureTotal = total(pureAmounts)
  if (!(pureTotal > 0)) return { problem: 'empty' } as const

  const strengths = rows.map(row => (mode === 'percent' ? row.strength : row.batchStrength ?? row.strength) / 100)
  const pureShares = pureAmounts.map(amount => amount / pureTotal)
  // What the mix weighs for each gram of pure oil in it.
  const mixPerPure = total(pureShares.map((share, i) => share / strengths[i]))

  const percentages = total(rows.map(row => row.amount))
  if (mode === 'percent' && aboveHundred(rows.map(row => row.amount))) return { problem: 'over', percentages } as const
  if (mode === 'parts') {
    const pure = rows.map(row => times(exact(row.amount), exact(row.strength)))
    const mix = rows.map((row, i) => row.batchStrength === undefined || row.batchStrength === row.strength ? exact(row.amount) : over(pure[i], exact(row.batchStrength)))
    const highest = over(exactTotal(pure), exactTotal(mix))
    if (above(concentration, highest)) return { problem: 'weak', highest } as const
  }

  const finished = mode === 'parts' ? concentration : mode === 'percent' ? pureTotal : 100 / mixPerPure
  const density = mode === 'oil' ? oilDensity : mixDensity(finished, oilDensity, solventDensity)
  const batch = unit === 'g' ? size : size * density
  const pureWeight = batch * finished / 100

  const lines = rows.map((row, i) => {
    const pure = pureWeight * pureShares[i]
    const weight = pure / strengths[i]
    const packWeight = row.packSize && row.packSize * (row.packUnit === 'ml' ? oilDensity : 1)
    // A pack cannot make a material stronger than itself, so its price says nothing about one.
    const bought = !row.packStrength ? weight : row.packStrength / 100 >= strengths[i] ? pure / row.packStrength * 100 : undefined
    return {
      weight,
      pure,
      /** Solvent already inside a dilution of the bought material. */
      diluent: weight - (bought ?? weight),
      oilShare: pureShares[i] * 100,
      finishedShare: pure / batch * 100,
      cost: packWeight && bought !== undefined && row.packPrice !== undefined ? bought * row.packPrice / packWeight : undefined,
    }
  })
  const mix = total(lines.map(line => line.weight))
  const solvent = mode === 'oil' ? 0 : leftOver(batch, mix)
  const solventMl = solvent / solventDensity
  // Dilutions use up solvent too, so making one never changes the cost.
  const solventBought = solvent + total(lines.map(line => line.diluent))
  const solventCost = solventBought < batch * 1e-12 ? 0 : solventPrice === undefined ? undefined : solventBought / solventDensity / 1000 * solventPrice
  const costs = [...lines.map(line => line.cost), solventCost]
  const known = total(costs.map(cost => cost ?? 0))
  return {
    problem: undefined,
    lines, batch, mix, solvent, solventMl, solventCost,
    /** Approximate, like the bottle weight. */
    mixMl: batch / density - solventMl,
    concentration: finished,
    /** Pure oil in the oils as weighed, before the solvent. */
    mixStrength: pureWeight / mix * 100,
    /** For one bottle. */
    cost: known,
    costComplete: costs.every(cost => cost !== undefined),
  } as const
}

/** How much of a bottle to dilute, from the wanted total or from what is already on the scale. */
export function dilute(known: 'total' | 'material' | 'solvent', grams: number, current: number, wanted: number) {
  if (wanted > current) return
  if (known === 'solvent' && wanted === current) return
  const material = known === 'total' ? grams * wanted / current
    : known === 'material' ? grams : grams * wanted / (current - wanted)
  const sum = material * current / wanted
  return { material, solvent: leftOver(sum, material), total: sum }
}

// OIML R 22 at 20 °C: the density in kg/m³ of ethanol and water, from the ethanol's share of the weight.
const oiml = [998.20123, -192.9769495, 389.1238958, -1668.103923, 13522.15441, -88292.78388, 306287.4042, -613838.1234, 747017.2998, -547846.1354, 223446.0334, -39032.85426]
const densityByWeight = (share: number) => oiml.reduceRight((sum, factor) => sum * share + factor, 0)

/** The ethanol's share of the weight, from 0 to 1, for a strength by volume. */
function ethanolShare(strength: number) {
  let low = 0, high = 1
  for (let i = 0; i < 60; i++) {
    const share = (low + high) / 2
    if (share * densityByWeight(share) / densityByWeight(1) < strength / 100) low = share
    else high = share
  }
  return (low + high) / 2
}
const alcoholDensity = (strength: number) => densityByWeight(ethanolShare(strength)) / 1000

/** The water that weakens alcohol. The mixture shrinks, so its volume is less than the two added together. */
export function weakenAlcohol(ml: number, current: number, wanted: number) {
  if (wanted > current) return
  const finalMl = ml * current / wanted
  const water = leftOver(finalMl * alcoholDensity(wanted), ml * alcoholDensity(current))
  return { water, waterMl: water / alcoholDensity(0), finalMl }
}

/** The alcohol and water that complete a batch after its oils. */
export function alcoholForBatch(grams: number, oil: number, current: number, wanted: number) {
  if (wanted > current) return
  const liquid = grams * (1 - oil / 100)
  const alcohol = liquid * ethanolShare(wanted) / ethanolShare(current)
  const water = leftOver(liquid, alcohol)
  return { alcohol, alcoholMl: alcohol / alcoholDensity(current), water, waterMl: water / alcoholDensity(0) }
}

/** Parts such as 6 to 4 to 1. */
export function accordParts(grams: number, parts: number[]) {
  const sum = total(parts)
  return sum > 0 ? parts.map(part => grams * part / sum) : undefined
}

/** Each percentage takes that much of what is left. The last material takes the rest. */
export function accordSteps(grams: number, shares: number[]) {
  let left = grams
  return shares.map((share, i) => {
    const weight = i === shares.length - 1 ? left : left * share / 100
    left = leftOver(left, weight)
    return weight
  })
}

/**
 * The highest concentration for one restricted substance spread over several materials.
 * The content and the limit share a unit: percent, or ppm for furocoumarins.
 */
export function substanceLimit(rows: { share: number; content: number }[], limit: number) {
  const contents = exactTotal(rows.map(row => times(exact(row.share), exact(row.content))))
  return { inFormula: total(rows.map(row => row.share / 100 * row.content)), highest: atMostHundred(times(exact(limit), exact(10_000)), contents) }
}

/** The highest concentration for phototoxic oils that each have a limit. Their shares of the limits add up. */
export function phototoxicLimit(rows: { share: number; limit: number }[]) {
  return atMostHundred(hundred, exactTotal(rows.map(row => over(exact(row.share), exact(row.limit)))))
}

function atMostHundred(top: Fraction, bottom: Fraction) {
  if (!bottom[0]) return hundred
  const highest = over(top, bottom)
  return passes(highest, hundred) ? hundred : highest
}

/** Three decimals below 1 g, for scales that read 0.001 g. */
export const weightDigits = (grams: number) => grams > 0 && grams < 0.9995 ? 3 : 2
export const formatWeight = (grams: number) => grams > 0 && grams < 0.0005 ? '<0.001' : grams.toFixed(weightDigits(grams))

/** Up to four decimals without trailing zeros, because restricted amounts can be very small. */
export const formatSmall = (value: number) => value > 0 && value < 0.00005 ? '<0.0001' : String(Number(value.toFixed(4)))

/** Two decimals, or up to four for a trace, so that a material never shows as 0%. */
export const formatPercent = (value: number) => value > 0 && value < 0.01 ? formatSmall(value) : value.toFixed(2)
export const formatVolume = (ml: number) => ml > 0 && ml < 0.05 ? '<0.1' : ml.toFixed(1)

/** Rounds a highest concentration down, so the shown value never passes the limit. */
export function roundDown([top, bottom]: Fraction) {
  const scale = top * 10n < bottom ? 10000 : 100
  return Number(top * BigInt(scale) / bottom) / scale
}
