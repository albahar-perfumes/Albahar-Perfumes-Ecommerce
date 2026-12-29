/** The place of the line with the cursor in an editable text, or nothing when the cursor is elsewhere. */
export function cursorLine(field: Element) {
  const { focusNode, focusOffset } = getSelection()!
  if (!focusNode || !field.contains(focusNode)) return
  const range = document.createRange()
  range.setStart(focusNode, focusOffset)
  // In Safari, a cursor after a Latin letter in Arabic text has no size, but the letter does.
  if (!range.getBoundingClientRect().height && focusNode instanceof Text && focusOffset) range.setStart(focusNode, focusOffset - 1)
  // A cursor in an empty line has no size.
  const node = focusNode.childNodes[focusOffset] ?? focusNode.lastChild ?? focusNode
  const line = range.getBoundingClientRect().height ? range : node instanceof Element ? node : node.parentElement!
  return line.getBoundingClientRect()
}
