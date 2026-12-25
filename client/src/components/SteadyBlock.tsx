import { Component, createRef, type ReactNode } from 'react'

interface SteadyBlockProps {
  /** Changes when content replaces its placeholder. Other updates, such as a new language, keep their normal layout. */
  step: string | number | boolean
  children: ReactNode
}

const held = new Set<SteadyBlock>()
let frame: number
let timer: number
let still: number
let lastY = 0
let movedDown = -Infinity

// The direction must be known before a reply arrives.
window.addEventListener('scroll', () => {
  if (window.scrollY !== lastY) movedDown = window.scrollY > lastY ? performance.now() : -Infinity
  lastY = window.scrollY
}, { passive: true })

// Chrome and Firefox would correct the same change a second time, so their scroll anchoring pauses until it is painted.
function pauseAnchoring(view: Window) {
  const { classList } = view.document.documentElement
  classList.add('page-steady')
  view.cancelAnimationFrame(frame)
  frame = view.requestAnimationFrame(() => { frame = view.requestAnimationFrame(() => classList.remove('page-steady')) })
}

const inView = ({ top, bottom }: DOMRect, view: Window) => bottom > 0 && top < view.innerHeight

/** The text and pictures on screen, in page order. The staff preview has no main or footer. */
function onScreen(view: Window) {
  const range = view.document.createRange()
  return Array.from(view.document.querySelectorAll('.home-page *, main *, footer *')).flatMap(el => {
    const box = el.getBoundingClientRect()
    const { top, left } = box
    if (box.width <= 1 || box.height <= 1 || !inView(box, view)) return []
    const text = Array.from(el.childNodes).find(node => node.nodeType === 3 && node.nodeValue?.trim())
    // A box without text of its own can span the spare space, and the padding around text looks blank.
    if (text) range.selectNode(text)
    if (text ? !inView(range.getBoundingClientRect(), view) : el.childElementCount) return []
    const cut = el.closest('[style*="max-height"]')
    if (cut && top >= cut.getBoundingClientRect().bottom - 1) return []
    return getComputedStyle(el).visibility === 'visible' ? [{ el, top, left }] : []
  })
}

/** The visible part of the control with keyboard focus. */
function focused(view: Window, seen: ReturnType<typeof onScreen>) {
  return seen.find(({ el }) => el.closest('a, button, input, select') === view.document.activeElement)
}

function follow(view: Window, seen?: { el: Element; top: number }) {
  const moved = seen && seen.el.getBoundingClientRect().top - seen.top
  // Even a scroll by 0 would stop a smooth one.
  if (moved) view.scrollBy({ top: moved, behavior: 'instant' })
}

const isAbove = (el: Element) => el.getBoundingClientRect().bottom <= 0

function inPlace({ el, top, left }: ReturnType<typeof onScreen>[number]) {
  const now = el.getBoundingClientRect()
  return Math.abs(now.top - top) < 1 && Math.abs(now.left - left) < 1
}

/** Closes spare space on the way down. It never scrolls the page, which would stop a flick or a smooth scroll. */
function closeEarly(view: Window) {
  // The staff preview scrolls in a frame of its own, so it only closes space after a pause.
  if (view !== window || performance.now() - movedDown > 150) return
  const blocks = [...held].filter(block => block.view === view && block.spare() >= 1 && block.fits())
  if (!blocks.length) return
  const seen = onScreen(view)
  const focus = focused(view, seen)
  // What follows moves up on screen only when the empty part reaches half of it. A focused control stays in place.
  const small = blocks.map(block => block.gap(seen) < view.innerHeight / 2)
  blocks.forEach((block, i) => {
    // Centred content beside a picture moves down, so text that has just left the screen could come back.
    const above = small[i] ? Array.from(block.content.current!.querySelectorAll('*')).filter(isAbove) : []
    // Closing the part above the screen as well could take what follows past the shopper unseen. That part waits for a pause.
    const putBack = block.clear(true)
    if (!(small[i] ? seen : focus ? [focus] : []).every(inPlace) || !above.every(isAbove)) putBack()
    else if (!block.box.current!.style.minHeight) block.stop?.()
  })
}

function wait() {
  clearTimeout(timer)
  cancelAnimationFrame(still)
  timer = window.setTimeout(() => afterFrames(3), 150)
}

// On a busy phone the pause can end before a smooth scroll draws its next step, and correcting the position would stop it.
function afterFrames(count: number) {
  still = requestAnimationFrame(() => {
    if (count > 1) afterFrames(count - 1)
    else new Set([...held].map(block => block.view)).forEach(settle)
  })
}

/** Tries each block without its spare space, and puts it back before the next paint if anything on screen would move. */
function settle(view: Window) {
  // Browsers count a layout shift when nested blocks shrink in the same frame, even if nothing on screen moves.
  if (view.document.documentElement.classList.contains('page-steady')) return wait()
  const blocks = [...held].filter(block => block.view === view)
  // Content that grew is cut off until now. Safari scrolls by whole pixels. Measured once for all blocks, the lost fractions do not add up.
  let before: ReturnType<typeof onScreen> | undefined
  for (const block of blocks) if (block.grew) block.open(before ??= onScreen(view))
  // Read once, so that empty blocks in a row close as one gap.
  const seen = onScreen(view)
  const { innerHeight } = view
  const gap = blocks.map(block => block.box.current!).find(box => inView(box.getBoundingClientRect(), view))
  // Once spare space fills half the screen the page looks empty, so it closes even if a strip on one side moves.
  // A focused control stays in place, or else the side that shows more. With neither, the gap closes mid-screen.
  const spares = blocks.filter(block => held.has(block) && block.spare() >= 1)
  const blank = spares.length > 0 && (!seen.length || spares.reduce((sum, block) => sum + block.spare(), 0) >= innerHeight / 2)
  const shows = ({ el, top }: typeof seen[number]) => Math.min(innerHeight - top, el.getBoundingClientRect().bottom)
  const kept = (blank ? focused(view, seen) ?? seen.sort((a, b) => shows(b) - shows(a))[0] : seen.at(-1))
    ?? (gap && { el: gap, top: innerHeight / 2 })
  // The other blocks wait for the next pause, so that only the gap moves anything.
  if (blank) wait()
  for (const block of blank ? spares : blocks.filter(block => held.has(block))) {
    const y = view.scrollY
    const putBack = block.clear()
    follow(view, kept)
    if (blank || seen.every(inPlace)) block.stop?.()
    else {
      putBack()
      if (view.scrollY !== y) view.scrollTo({ top: y, behavior: 'instant' })
    }
  }
  for (const block of held) block.y = block.view.scrollY
}

/**
 * Keeps the page still when a late block turns out taller, shorter or empty. Safari has no scroll anchoring of its own.
 * The block holds its height and its `steady-spare` elements until everything on screen can stay in place without them.
 */
export class SteadyBlock extends Component<SteadyBlockProps, unknown, number | null> {
  box = createRef<HTMLDivElement>()
  content = createRef<HTMLDivElement>()
  grew = false
  y = 0
  stop?: () => void

  // The staff preview draws the homepage inside a frame.
  get view() { return this.box.current!.ownerDocument.defaultView! }

  getSnapshotBeforeUpdate(previous: SteadyBlockProps) {
    if (previous.step === this.props.step) return null
    const box = this.box.current!
    pauseAnchoring(this.view)
    const { height } = box.getBoundingClientRect()
    // A page that gets shorter, even for a moment, loses its scroll position near the end.
    box.style.minHeight = `${height}px`
    // Spare elements that have already gone must not come back.
    if (!box.querySelector('.steady-spare')) box.dataset.held = ''
    return height
  }

  componentDidUpdate(_previous: SteadyBlockProps, _state: unknown, before: number | null) {
    if (before === null) return
    this.stop?.()
    const { view } = this
    const box = this.box.current!
    const growth = this.content.current!.getBoundingClientRect().height - before
    this.grew = growth > 0
    const { top, bottom, height } = box.getBoundingClientRect()
    // Nothing on screen can move when the change starts below it.
    if ((growth > 0 ? bottom - growth : top) >= view.innerHeight) return void this.clear()
    // The margin keeps the focus ring visible.
    if (growth > 0) Object.assign(box.style, { maxHeight: `${height - growth}px`, overflow: 'clip', overflowClipMargin: '6px' })
    const width = box.clientWidth
    const ac = new AbortController()
    const { signal } = ac
    this.stop = () => { held.delete(this); ac.abort() }
    view.addEventListener('scroll', () => {
      if (view.scrollY === this.y) return
      closeEarly(view)
      wait()
    }, { passive: true, signal })
    // Back to top and the Home key take a few frames to start moving the page.
    for (const action of ['click', 'keydown']) view.addEventListener(action, wait, { signal })
    // The held height no longer fits after a phone turns.
    view.addEventListener('resize', () => { if (box.clientWidth !== width) this.open() }, { signal })
    // The browser has already scrolled to the focused link, so the page must not move again.
    box.addEventListener('focusin', ({ target }) => {
      if ((target as Element).getBoundingClientRect().bottom <= box.getBoundingClientRect().bottom + 1) return
      this.stop?.()
      this.clear()
    }, { signal })
    held.add(this)
    closeEarly(view)
    wait()
  }

  componentWillUnmount() { this.stop?.() }

  edges() {
    const box = this.box.current!
    const top = box.querySelector('[data-held] .steady-spare')?.getBoundingClientRect().top ?? this.content.current!.getBoundingClientRect().bottom
    return { top, bottom: box.getBoundingClientRect().bottom }
  }

  /** The height of the spare space on screen. */
  spare() {
    const { top, bottom } = this.edges()
    return Math.max(0, Math.min(bottom, this.view.innerHeight) - Math.max(top, 0))
  }

  /** The height of the empty part of the screen around the spare space. */
  gap(seen: ReturnType<typeof onScreen>) {
    const { top, bottom } = this.edges()
    let start = 0
    let end = this.view.innerHeight
    for (const { el } of seen) {
      const box = el.getBoundingClientRect()
      if (box.top + box.bottom < top + bottom) start = Math.max(start, box.bottom)
      else end = Math.min(end, box.top)
    }
    return end - start
  }

  /** Whether the page stays long enough for its scroll position without the spare space below the top of the screen. */
  fits() {
    const { view } = this
    const { top, bottom } = this.edges()
    return view.document.documentElement.scrollHeight - (bottom - Math.max(top, 0)) >= view.scrollY + view.innerHeight
  }

  /** Shows all of the content, even if what follows moves. */
  open(seen = onScreen(this.view)) {
    this.stop?.()
    this.clear()
    follow(this.view, focused(this.view, seen) ?? seen[0])
  }

  /** Takes the content's own height, or enough to still reach the top of the screen. Returns a function that undoes it. */
  clear(keepAbove = false) {
    const box = this.box.current!
    const spare = box.dataset.held
    const styles = box.style.cssText
    pauseAnchoring(this.view)
    delete box.dataset.held
    box.style.cssText = ''
    if (keepAbove) {
      const { top, bottom } = box.getBoundingClientRect()
      if (bottom < 0) box.style.minHeight = `${Math.ceil(-top)}px`
    }
    return () => {
      if (spare !== undefined) box.dataset.held = spare
      box.style.cssText = styles
    }
  }

  render() { return <div ref={this.box}><div ref={this.content}>{this.props.children}</div></div> }
}
