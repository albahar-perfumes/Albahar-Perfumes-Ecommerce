import { escapeText, isSetting, policyLink, settingText, type PolicySetting, type PolicyValues } from '../../../../server/lib/policies'

export type Language = 'ar' | 'en'
export type Tag = 'h2' | 'p' | 'li'
type Run = { text: string; bold: boolean; href?: string }

/** A store setting inside the text. Staff can move or delete it, but not type in it. */
function settingChip(name: PolicySetting, values: PolicyValues, lang: Language) {
  return `<span class="pe-setting" data-setting="${name}" contenteditable="false">${escapeText(settingText(name, values, lang))}</span>`
}

/** Turns stored text into text for the editor. */
export function editorHtml(html: string, values: PolicyValues, lang: Language) {
  return html.replace(/\{(\w+)\}/g, (all, name: string) => isSetting(name) ? settingChip(name, values, lang) : all)
}

/** Replaces all the text and puts the cursor at the end of the first part that differs. */
export function replaceText(sheet: HTMLElement, html: string, values: PolicyValues, lang: Language) {
  const before = Array.from(sheet.children, node => node.outerHTML)
  sheet.innerHTML = editorHtml(html, values, lang)
  sheet.focus({ preventScroll: true })
  const blocks = Array.from(sheet.children), place = blocks.find((node, i) => node.outerHTML !== before[i]) ?? blocks.at(-1) ?? sheet
  const selection = getSelection()!
  selection.selectAllChildren(place)
  selection.collapseToEnd()
  place.scrollIntoView({ block: 'nearest' })
}

/**
 * Turns each {setting} in the edited text into its shaded value. Browsers move or unwrap such an element
 * when a command inserts it, so commands insert the plain name and this replaces it.
 */
export function shadeSettings(sheet: HTMLElement, values: PolicyValues, lang: Language) {
  const walker = document.createTreeWalker(sheet, NodeFilter.SHOW_TEXT), nodes: Text[] = []
  while (walker.nextNode()) nodes.push(walker.currentNode as Text)
  let last: Text | undefined
  for (let node of nodes) for (let found; (found = /\{(\w+)\}/.exec(node.data));) {
    const [all, name] = found
    if (!isSetting(name)) break
    const rest = node.splitText(found.index)
    rest.data = rest.data.slice(all.length)
    // The cursor needs a place after the value.
    if (!rest.data && !rest.nextSibling) rest.data = '\u00a0'
    const holder = document.createElement('template')
    holder.innerHTML = settingChip(name, values, lang)
    rest.before(holder.content)
    node = last = rest
  }
  if (last) getSelection()!.collapse(last, 0)
}

const ignored = new Set(['script', 'style', 'title', 'template', 'noscript'])
const inline = new Set(['a', 'abbr', 'b', 'bdi', 'bdo', 'cite', 'code', 'del', 'em', 'font', 'i', 'ins', 'label', 'mark', 'o:p', 's', 'small', 'span', 'strike', 'strong', 'sub', 'sup', 'u'])

function writeRuns(runs: Run[]) {
  const words = ({ text, bold }: Run) => bold && text.trim() ? `<strong>${escapeText(text)}</strong>` : escapeText(text)
  let html = ''
  for (let i = 0; i < runs.length; i++) {
    const { href } = runs[i], start = i
    while (href && runs[i + 1]?.href === href) i++
    const group = runs.slice(start, i + 1)
    const text = group.map(words).join('')
    html += href && group.some(run => run.text.trim()) ? `<a href="${escapeText(href)}">${text}</a>` : text
  }
  return html
}

/**
 * Reads what a browser made of the text and writes the few tags that the server accepts.
 * Browsers and pasted text use many others. Their words stay, and their formatting goes.
 * Only pasted text can be bold through a style. While staff type, browsers add styles that the editor hides.
 */
export function readText(root: Node, pasted = false) {
  const blocks: { tag: Tag; runs: Run[] }[] = []
  let open: Run[] | undefined
  function add(text: string, tag: Tag, bold: boolean, href?: string) {
    if (!open) {
      text = text.trimStart()
      if (!text) return
      blocks.push({ tag, runs: open = [] })
    }
    const last = open.at(-1)
    if (last?.text.endsWith(' ')) text = text.replace(/^ /, '')
    if (!text) return
    if (last && last.bold === bold && last.href === href) last.text += text
    else open.push({ text, bold, href })
  }
  function walk(node: Node, tag: Tag, bold: boolean, href?: string) {
    if (node.nodeType === Node.TEXT_NODE) return add((node.nodeValue ?? '').replace(/[ \t\r\n\u00a0]+/g, ' '), tag, bold, href)
    if (!(node instanceof HTMLElement)) return
    const name = node.localName, setting = node.dataset.setting
    if (ignored.has(name)) return
    if (setting && isSetting(setting)) return add(`{${setting}}`, tag, bold, href)
    if (name === 'br') { open = undefined; return }
    const weight = pasted && node.style.fontWeight
    if (weight) bold = weight === 'bold' || Number(weight) >= 600
    else if (name === 'b' || name === 'strong') bold = true
    const address = name === 'a' && node.getAttribute('href')
    if (address && policyLink.test(address)) href = address
    const block = !inline.has(name)
    if (block) {
      open = undefined
      tag = /^h[1-6]$/.test(name) ? 'h2' : name === 'li' ? 'li' : name === 'ul' || name === 'ol' ? 'p' : tag
    }
    node.childNodes.forEach(child => walk(child, tag, bold, href))
    if (block) open = undefined
  }
  walk(root, 'p', false)

  return writeBlocks(blocks.flatMap(({ tag, runs }) => {
    const last = runs[runs.length - 1]
    last.text = last.text.trimEnd()
    return runs.some(run => run.text) ? { tag, html: writeRuns(runs) } : []
  }))
}

function writeBlocks(blocks: { tag: Tag; html: string }[]) {
  let all = '', list = false
  for (const { tag, html } of blocks) {
    if (list !== (tag === 'li')) all += list ? '</ul>' : '<ul>'
    list = tag === 'li'
    // Headings hold plain words, so the contents list can repeat them.
    all += `<${tag}>${tag === 'h2' ? html.replace(/<[^>]*>/g, '') : html}</${tag}>`
  }
  return list ? `${all}</ul>` : all
}

/**
 * Turns the selected lines into paragraphs, headings or list items. The browser commands for this nest lists inside
 * paragraphs, leave text without a paragraph and move the cursor, each in its own way.
 */
export function formatBlocks(sheet: HTMLElement, range: Range, wanted: Tag, values: PolicyValues, lang: Language) {
  // Two characters that no one types keep the selection while the text is written again.
  const from = '\uE000', to = '\uE001', { collapsed } = range
  const end = range.cloneRange()
  end.collapse(false)
  end.insertNode(document.createTextNode(to))
  range.insertNode(document.createTextNode(from))
  let blocks = Array.from(readText(sheet).matchAll(/<(h2|p|li)>(.*?)<\/\1>/g), ([, tag, html]) => ({ tag: tag as Tag, html }))
  let first = blocks.findIndex(block => block.html.includes(from)), last = blocks.findIndex(block => block.html.includes(to))
  // Selecting everything can start and end outside the lines, and selecting one line can end at the start of the next.
  if (!collapsed && first < last && blocks[first].html === from) blocks[first + 1].html = from + blocks[first + 1].html
  if (!collapsed && first < last && blocks[last].html.startsWith(to)) {
    blocks[last].html = blocks[last].html.slice(1)
    blocks[last - 1].html += to
  }
  blocks = blocks.filter(({ html }) => html && html !== from)
  first = blocks.findIndex(block => block.html.includes(from)); last = blocks.findIndex(block => block.html.includes(to))
  const chosen = blocks.slice(first, last + 1), tag = wanted === 'li' && chosen.every(block => block.tag === 'li') ? 'p' : wanted
  for (const block of chosen) block.tag = tag
  sheet.innerHTML = editorHtml(writeBlocks(blocks), values, lang)

  const selected = document.createRange()
  for (const mark of [from, to]) {
    const walker = document.createTreeWalker(sheet, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const node = walker.currentNode as Text, at = node.data.indexOf(mark)
      if (at < 0) continue
      node.deleteData(at, 1)
      if (mark === from) selected.setStart(node, at)
      else selected.setEnd(node, at)
      break
    }
  }
  const node = selected.endContainer as Text, line = node.parentElement!.closest('h2, p, li')!
  // The cursor needs a place in an empty line and after a store setting.
  if (!line.textContent) { line.innerHTML = '<br>'; selected.setStart(line, 0); selected.collapse(true) }
  else if (!node.data && collapsed) { node.data = '\u00a0'; selected.setStart(node, 0); selected.collapse(true) }
  const selection = getSelection()!
  selection.removeAllRanges()
  selection.addRange(selected)
}

export function readPasted(html: string) { return readText(new DOMParser().parseFromString(html, 'text/html').body, true) }
export function readPlain(text: string) {
  return text.split(/[\r\n]+/).filter(line => line.trim()).map(line => `<p>${escapeText(line.replace(/\s+/g, ' ').trim())}</p>`).join('')
}

/** Finds each [missing detail], including a bracket without its pair. Bold text or a link can split one between nodes. */
export function findGaps(root: Node) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const nodes: { node: Text; start: number }[] = []
  let text = '', block: Element | null | undefined
  while (walker.nextNode()) {
    const node = walker.currentNode as Text, parent = node.parentElement!.closest('h2, p, li, div')
    if (block && parent !== block) text += '\n'
    block = parent
    nodes.push({ node, start: text.length })
    // Staff cannot fill in a detail that comes from the store settings here.
    text += node.parentElement!.dataset.setting ? node.data.replace(/[[\]]/g, ' ') : node.data
  }
  return Array.from(text.matchAll(/\[[^[\]\n]*\]?|\]/g), ({ index, 0: found }) => {
    const range = document.createRange(), end = index + found.length
    const first = nodes.findLast(n => n.start <= index)!, last = nodes.findLast(n => n.start < end)!
    range.setStart(first.node, index - first.start)
    range.setEnd(last.node, end - last.start)
    return range
  })
}

/** Accepts an address as staff usually type it. Returns null if a shopper could not open it safely. */
export function linkAddress(value: string) {
  value = value.trim()
  if (value.startsWith(`${location.origin}/`)) value = value.slice(location.origin.length)
  if (/^[^\s@:/]+@[^\s@/]+\.[^\s@/]+$/.test(value)) value = `mailto:${value}`
  else if (/^\+?\d[\d -]{6,}$/.test(value)) value = `tel:${value.replace(/[ -]/g, '')}`
  else if (/^www\./i.test(value)) value = `https://${value}`
  return policyLink.test(value) ? value : null
}
