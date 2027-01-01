import { createRequire } from 'node:module'
import bidiFactory from 'bidi-js'
import PDFDocument from 'pdfkit'

const resolve = createRequire(import.meta.url).resolve
const latin = openFont('@fontsource/inter/files/inter-latin-400-normal.woff')
const arabic = openFont('@fontsource/noto-naskh-arabic/files/noto-naskh-arabic-all-400-normal.woff')
const bidi = bidiFactory()

/** Opens a font once for all invoices. It remembers the glyphs of the last 200 texts, because invoices share most of them. */
function openFont(file: string) {
  const { font } = new PDFDocument({ font: resolve(file) })._font
  const shape = font.layout.bind(font)
  const recent = new Map<string, PDFKit.GlyphRun>()
  // Every text here has the same features, so the text alone identifies its glyphs.
  font.layout = (text, features) => {
    const run = recent.get(text) ?? shape(text, features)
    recent.delete(text)
    recent.set(text, run)
    if (recent.size > 200) recent.delete(recent.keys().next().value!)
    // PDFKit scales the positions in place, so each call gets its own.
    return Object.assign(Object.create(run), { positions: run.positions.map(position => ({ ...position })) })
  }
  return font
}

// Reorder runs, not glyphs. Fontkit needs the original letters together to
// shape connected Arabic. Explicit features keep each run in one layout pass.
function visualRuns(text: string, rtl: boolean) {
  if (!/\p{Script=Arabic}/u.test(text)) return [text]
  const embedding = bidi.getEmbeddingLevels(text, rtl ? 'rtl' : 'ltr')
  const runs: string[] = []
  let level = -1
  for (const i of bidi.getReorderedIndices(text, embedding)) {
    if (embedding.levels[i] !== level) {
      runs.push('')
      level = embedding.levels[i]
    }
    const last = runs.length - 1
    if (level % 2) runs[last] = (bidi.getMirroredCharacter(text[i]) ?? text[i]) + runs[last]
    else runs[last] += text[i]
  }
  return runs
}

export function invoiceLayout(id: number, rtl: boolean) {
  const pdf = new PDFDocument({ size: 'A4', margin: 48, info: { Title: `ALB-${id}` } })
  const options: PDFKit.Mixins.TextOptions = { lineBreak: false, baseline: 'alphabetic', features: [] }
  let y = 68

  function layout(text: string, size: number) {
    const runs = visualRuns(text, rtl).map(str => {
      const ar = /\p{Script=Arabic}/u.test(str)
      const font = ar ? arabic : latin
      const points = ar ? size * 1.22 : size
      const width = pdf.font(font).fontSize(points).widthOfString(str, options)
      return { font, points, str, width }
    })
    return { runs, width: runs.reduce((sum, r) => sum + r.width, 0) }
  }

  function lines(text: string, size: number, width: number) {
    const result = []
    let current = ''
    for (const word of text.trim().split(/\s+/)) {
      const next = current ? `${current} ${word}` : word
      if (layout(next, size).width <= width) { current = next; continue }
      if (current) result.push(layout(current, size))
      current = ''
      for (const char of word) {
        if (layout(current + char, size).width > width) {
          result.push(layout(current, size))
          current = ''
        }
        current += char
      }
    }
    if (current) result.push(layout(current, size))
    return result
  }

  function draw(line: ReturnType<typeof layout> | undefined, right: boolean) {
    if (!line) return
    let x = right ? 547 - line.width : 48
    for (const run of line.runs) {
      pdf.font(run.font).fontSize(run.points).text(run.str, x, y, options)
      x += run.width
    }
  }

  function row(label: string, value = '', size = 11) {
    const labels = lines(label, size, value ? 320 : 499)
    const values = lines(value, size, 166)
    pdf.fillColor(size > 11 ? '#765325' : '#292620')
    for (let i = 0; i < Math.max(labels.length, values.length); i++) {
      if (y > 777) { pdf.addPage(); y = 68 }
      draw(labels[i], rtl)
      draw(values[i], !rtl)
      y += size * 1.75
    }
    y += 6
  }

  function rule() {
    if (y > 750) { pdf.addPage(); y = 68; return }
    pdf.moveTo(48, y - 6).lineTo(547, y - 6).strokeColor('#b39765').stroke()
    y += 20
  }
  return { pdf, row, rule }
}
