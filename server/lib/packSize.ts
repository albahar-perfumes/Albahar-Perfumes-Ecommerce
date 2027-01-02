// Compare only explicit pack sizes. A free-form name like "Small" says nothing about volume.
export function packSize(label: string | null) {
  const text = label?.trim().replace(/[٠-٩۰-۹０-９]/g, digit => String(digit.charCodeAt(0) & 15)).replace('٫', '.')
  const match = text?.match(/^(?:(\d+)\s*[×x]\s*)?(\d+(?:\.\d+)?)\s*(ml|مل|gm?|غرام|جرام|غ|جم)$/i)
  if (!match) return
  const [, count = '1', amount, unit] = match
  return `${Number(count)}x${Number(amount)}${/^(ml|مل)$/i.test(unit) ? 'ml' : 'g'}`
}
