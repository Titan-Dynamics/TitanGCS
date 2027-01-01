/**
 * How the interface moves; the rules are in spec/docs/05-ui-design-system.md, "Motion". What appears or changes state moves by
 * CSS, with the times in motion.css. Here is what CSS alone cannot do: what leaves, what slides from one place to another, and
 * which way a page comes from.
 *
 * Nothing waits for a movement. The page is as it will be at once: what has left is gone from it and only its picture fades, a
 * press goes to what is there now.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { showLayer } from '../components/layer.ts'
import { token } from './tokens.ts'

/** The theme's times, in ms, and how things slow down. Each movement asks for them as it starts. */
const time = (name: 'motion.quick' | 'motion.normal' | 'motion.long') => { const v = token(name); return Number.parseFloat(v) * (v.endsWith('ms') ? 1 : 1000) }
const normal = () => time('motion.normal'), long = () => time('motion.long')
const ease = () => token('motion.ease'), easeMove = () => token('motion.easeMove'), easeLeave = () => token('motion.easeLeave')

// (the unit tests have no window)
const page = typeof window === 'undefined' ? undefined : window
const reduced = page?.matchMedia('(prefers-reduced-motion: reduce)')
/** Nothing is to move: the system asks for it, or nobody sees the window. */
export const still = (): boolean => reduced?.matches === true || document.hidden

/** Where the last press was: a new theme spreads from it. */
let pressed: { x: number; y: number; at: number } | undefined
page?.addEventListener('pointerdown', (e) => { pressed = { x: e.clientX, y: e.clientY, at: performance.now() } }, { capture: true, passive: true })
const lastPress = (): { x: number; y: number } | undefined => (pressed && performance.now() - pressed.at < 700 ? pressed : undefined)

// What leaves

export type Leaving = 'window' | 'menu' | 'toast' | 'fade'
const ways: Record<Leaving, { to: Keyframe; /** of motion.normal */ share: number }> = {
  window: { to: { opacity: 0, transform: 'scale(.97)' }, share: .68 },
  menu: { to: { opacity: 0, transform: 'scale(.98)' }, share: .55 },
  toast: { to: { opacity: 0, transform: 'translateX(32px)' }, share: .73 },
  fade: { to: { opacity: 0 }, share: .55 },
}
/** Too much to copy for a tenth of a second of picture. */
const MOST = 3000
const looks = ['border', 'padding', 'color', 'background', 'overflow', 'display', 'box-shadow', 'border-radius'] as const

/** A copy that only looks like it: no name, no id, nothing that loads or plays, and what is drawn or typed or scrolled carried over. */
function picture(el: HTMLElement): HTMLElement {
  const copy = el.cloneNode(true) as HTMLElement
  const from = [el, ...el.querySelectorAll<HTMLElement>('*')], to = [copy, ...copy.querySelectorAll<HTMLElement>('*')]
  const scrolled: [HTMLElement, HTMLElement][] = []
  from.forEach((a, i) => {
    const b = to[i]!
    if (a instanceof HTMLCanvasElement) (b as HTMLCanvasElement).getContext('2d')?.drawImage(a, 0, 0)
    else if ((a instanceof HTMLInputElement && a.type !== 'file') || a instanceof HTMLTextAreaElement) (b as HTMLInputElement).value = a.value
    if (a.scrollTop || a.scrollLeft) scrolled.push([a, b])
    for (const name of ['name', 'autofocus', 'role', 'aria-label', 'data-window', 'data-tip', 'data-tab-group']) b.removeAttribute(name)
    // a drawing's own ids are what its parts refer to
    if (!(b instanceof SVGElement)) b.removeAttribute('id')
  })
  for (const b of copy.querySelectorAll('iframe, webview, video, audio, object, embed')) b.remove()
  let box = copy
  if (copy instanceof HTMLDialogElement) {
    box = document.createElement('div')
    box.className = copy.className
    box.style.cssText = copy.style.cssText
    box.append(...copy.childNodes)
  }
  // the places are set once it is in the page
  queueMicrotask(() => { for (const [a, b] of scrolled) (a === el ? box : b).scrollTo(a.scrollLeft, a.scrollTop) })
  return box
}

/** A job that got to its end fills its bar there, in the picture, when its window went before the bar had caught up. The ms that takes. */
function fillUp(copy: HTMLElement): number {
  let ms = 0
  for (const mark of copy.querySelectorAll<HTMLElement>('.bar[aria-valuenow="100"]>.fill')) {
    const at = Number(/-?[\d.]+/.exec(mark.style.transform)?.[0] ?? 0)
    if (at > -0.5) continue
    mark.animate([{ transform: `translateX(${at}%)` }, { transform: 'translateX(0)' }], { duration: 160, easing: 'ease-out', fill: 'forwards' })
    // and is seen full
    ms = 260
  }
  return ms
}

/** Leaves a picture of an element that is about to go, above everything, and takes it away again. */
function leave(el: HTMLElement, way: Leaving): void {
  if (still() || !el.isConnected || el.getElementsByTagName('*').length > MOST) return
  // one that was still arriving goes back from where it had got to
  const was = getComputedStyle(el), start = { opacity: was.opacity, transform: was.transform }
  // one that is minimized is not seen to go
  if (was.visibility === 'hidden') return
  for (const a of el.getAnimations()) a.cancel()
  const r = el.getBoundingClientRect()
  if (!r.width || !r.height) return
  const copy = picture(el)
  const now = getComputedStyle(el)
  for (const p of looks) copy.style.setProperty(p, now.getPropertyValue(p))
  Object.assign(copy.style, {
    position: 'fixed', inset: 'auto', margin: '0', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`,
    maxWidth: 'none', maxHeight: 'none', minWidth: '0', minHeight: '0', pointerEvents: 'none',
  })
  copy.classList.add('leaving')
  copy.inert = true
  copy.ariaHidden = 'true'
  copy.setAttribute('popover', 'manual')
  document.body.append(copy)
  showLayer(copy)
  const { to, share } = ways[way], whole = { opacity: now.opacity, transform: now.transform }
  const gone = () => copy.remove()
  const delay = fillUp(copy)
  copy.style.setProperty('--hold', `${delay}ms`)
  // one that is held for its bar comes all the way in meanwhile: a job done as its window opened left it standing there half seen
  if (delay) copy.animate([start, whole], { duration: Math.min(delay, normal()) / 2, easing: ease(), fill: 'both' })
  copy.animate([delay ? whole : start, to], { duration: normal() * share, delay, easing: easeLeave(), fill: delay ? 'forwards' : 'both' }).finished.then(gone, gone)
  // it only went out of sight with the screen it is on, or stayed after all
  queueMicrotask(() => { if (el.isConnected) gone() })
}
/**
 * A window goes to its place on the bar at the left, smaller and smaller, or comes back out of it, as a system's own do. It is
 * seen on its way there though it is hidden by then, and over the bar.
 */
export function toBar(el: HTMLElement, place: DOMRect, back: boolean): void {
  if (still()) return
  for (const a of el.getAnimations()) a.cancel()
  const r = el.getBoundingClientRect()
  if (!r.width || !r.height) return
  const small = Math.min(place.width / r.width, place.height / r.height), all = { visibility: 'visible', transformOrigin: '0 0' }
  const by = `${place.left + (place.width - r.width * small) / 2 - r.left}px, ${place.top + (place.height - r.height * small) / 2 - r.top}px`
  const way = [{ ...all, transform: 'translate(0, 0) scale(1)', opacity: 1 }, { ...all, opacity: .85, offset: .75 }, { ...all, transform: `translate(${by}) scale(${small})`, opacity: 0 }]
  const timing = { duration: long() * 1.15, easing: token('motion.easeTurn'), direction: back ? 'reverse' as const : 'normal' as const }
  el.animate(way, timing)
  el.parentElement?.animate([{ zIndex: 60 }, { zIndex: 60 }], timing)
}
/** The element leaves in its way when its component goes. Call it before an effect that closes the element. */
export function useLeave(el: RefObject<HTMLElement | null>, way: Leaving): void {
  useLayoutEffect(() => {
    const box = el.current
    return () => { if (box) leave(box, way) }
  }, [el, way])
}

// Pages

/**
 * The ref of the page that is open. When another one opens it arrives from the side it stands at: `index` is its place among the
 * pages, along the strip or down the list that chooses them. The first one, and one that only comes back with its screen, is there at once.
 * `far`, in px, is how far it comes; with 0 it only fades in.
 */
export function useArrive(page: string | undefined, index: number, axis: 'x' | 'y', far = 14): (el: HTMLElement | null) => void {
  const last = useRef({ page, index })
  return (el) => {
    if (!el || last.current.page === page) return
    const by = index < last.current.index ? -far : far
    last.current = { page, index }
    if (!still()) el.animate([{ opacity: 0, translate: axis === 'x' ? `${by}px 0` : `0 ${by}px` }, { opacity: 1, translate: '0 0' }], { duration: normal() * .77, easing: ease() })
  }
}

// What is chosen

/**
 * The mark of what is chosen slides to the next one. The mark is a pseudo-element of the chosen element, so that it is right
 * without this. `sized`: it has the element's width, which may be another one there.
 */
export function useGlide(box: RefObject<HTMLElement | null>, chosen: string, marks: readonly { of: '::before' | '::after'; sized?: 'width' | 'both' }[]): void {
  const last = useRef<Element>(undefined)
  useLayoutEffect(() => {
    const now = box.current?.querySelector(chosen) ?? undefined
    const was = last.current
    last.current = now
    if (!now || !was || now === was || !was.isConnected || still()) return
    const a = was.getBoundingClientRect(), b = now.getBoundingClientRect()
    if (!a.width || !b.width) return
    for (const { of, sized } of marks) {
      const size = (r: DOMRect) => ({ ...(sized && { width: `${r.width}px` }), ...(sized === 'both' && { height: `${r.height}px` }) })
      now.animate([{ translate: `${a.left - b.left}px ${a.top - b.top}px`, ...size(a) }, { translate: '0 0', ...size(b) }], { duration: normal(), easing: easeMove(), pseudoElement: of })
    }
  })
}

// What changes its place

/** Slides an element from where it was to where it is. */
export function slideFrom(el: Element, from: { left: number; top: number }): void {
  const to = el.getBoundingClientRect()
  const x = from.left - to.left, y = from.top - to.top
  if (still() || (Math.abs(x) < 1 && Math.abs(y) < 1)) return
  el.animate([{ translate: `${x}px ${y}px` }, { translate: '0 0' }], { duration: normal(), easing: easeMove() })
}
/** The children with a `data-flip` name slide to their new places when one comes, goes or is moved. Not when the box is resized or scrolled. */
export function useFlip(box: RefObject<HTMLElement | null>): void {
  const last = useRef<{ names: string; at: Map<string, { left: number; top: number }> }>(undefined)
  useLayoutEffect(() => {
    const root = box.current
    if (!root) return
    const at = new Map<string, { left: number; top: number }>()
    const all = [...root.querySelectorAll<HTMLElement>('[data-flip]')]
    // offsets, which neither scrolling nor a movement under way changes
    for (const el of all) at.set(el.dataset['flip']!, { left: root.offsetLeft + el.offsetLeft, top: root.offsetTop + el.offsetTop })
    const names = [...at.keys()].join('\n')
    const was = last.current
    last.current = { names, at }
    if (!was || was.names === names || still() || !root.offsetWidth) return
    for (const el of all) {
      const a = was.at.get(el.dataset['flip']!), b = at.get(el.dataset['flip']!)!
      // a new one, unless it has its own way to come
      if (!a && !el.getAnimations().length) el.animate([{ opacity: 0, scale: .97 }, { opacity: 1, scale: 1 }], { duration: normal(), easing: ease() })
      if (a && (a.left !== b.left || a.top !== b.top)) el.animate([{ translate: `${a.left - b.left}px ${a.top - b.top}px` }, { translate: '0 0' }], { duration: normal(), easing: easeMove() })
    }
  })
}
/** Where an element is in the one around it, whatever moves meanwhile: offsets, which no movement changes. */
function placeIn(el: HTMLElement, around: HTMLElement): { left: number; top: number } {
  // the one around it is what its offsets go by, or both have the same one further out
  return el.offsetParent === around ? { left: el.offsetLeft + around.clientLeft, top: el.offsetTop + around.clientTop }
    : { left: el.offsetLeft - around.offsetLeft, top: el.offsetTop - around.offsetTop }
}
/**
 * All that comes, goes or moves up and down in a list, its cards and what is in them, whichever component does it: what is new
 * fades in, of what went a picture fades where it was, and the rest slides to its place. What is there as the list opens is there
 * at once. A text that changes does not move: it may be a value of the vehicle's.
 */
export function useSettle(box: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const root = box.current
    if (!root) return
    type Place = { left: number; top: number; width: number; height: number }
    let was = new Map<Element, Place>()
    const slides = new WeakMap<Element, Animation>()
    const measure = () => {
      was = new Map()
      for (const el of root.querySelectorAll<HTMLElement>('*')) {
        if (el instanceof HTMLElement && el.offsetWidth && !el.closest('.leaving')) was.set(el, { ...placeIn(el, el.parentElement!), width: el.offsetWidth, height: el.offsetHeight })
      }
    }
    // a card that grows by a text of its own is no movement, and is where it is the next time
    const sizes = new ResizeObserver(measure)
    const watch = () => {
      sizes.disconnect()
      for (const el of root.children) if (!el.classList.contains('leaving')) sizes.observe(el)
    }
    const fade = (el: HTMLElement, around: HTMLElement, at: Place) => {
      const copy = picture(el)
      Object.assign(copy.style, { position: 'absolute', margin: '0', left: '0', top: '0', boxSizing: 'border-box', width: `${at.width}px`, height: `${at.height}px`, pointerEvents: 'none' })
      copy.classList.add('leaving')
      copy.inert = true
      copy.ariaHidden = 'true'
      around.append(copy)
      const now = placeIn(copy, around)
      Object.assign(copy.style, { left: `${at.left - now.left}px`, top: `${at.top - now.top}px` })
      const gone = () => copy.remove()
      copy.animate([{ offset: 0 }, { opacity: 0 }], { duration: normal() * ways.fade.share, easing: easeLeave(), fill: 'forwards' }).finished.then(gone, gone)
    }
    const changes = new MutationObserver((records) => {
      const ours = (n: Node): n is HTMLElement => n instanceof HTMLElement && !n.classList.contains('leaving')
      const came = new Set(records.flatMap((r) => [...r.addedNodes].filter(ours))), went = new Map(records.flatMap((r) => [...r.removedNodes].filter(ours).map((n) => [n, r.target as HTMLElement] as const)))
      if (!came.size && !went.size) return
      const before = was
      measure()
      watch()
      if (still() || !root.offsetWidth) return
      for (const [el, around] of went) {
        const at = before.get(el)
        // one that only changed its place among the others is still there
        if (at && !el.isConnected && around.isConnected) fade(el, around, at)
      }
      for (const [el, b] of was) {
        const a = before.get(el), top = el.parentElement === root
        if (!a) {
          // in one that is new itself it comes with that
          if (came.has(el as HTMLElement) && (top || before.has(el.parentElement!))) el.animate([{ opacity: 0, ...(top && { scale: .97 }), offset: 0 }], { duration: normal(), easing: ease() })
          continue
        }
        const timing = { duration: normal(), easing: easeMove() }
        if (Math.abs(a.top - b.top) >= 1) {
          // one that is on its way goes on from where it is
          const on = slides.get(el), by = on?.playState === 'running' ? Number.parseFloat(getComputedStyle(el).translate.split(' ')[1] ?? '0') : 0
          on?.cancel()
          slides.set(el, el.animate([{ translate: `0 ${a.top - b.top + by}px` }, { translate: '0 0' }], timing))
        }
        // its new part is uncovered as what is below it makes room
        if (top && b.height - a.height >= 1) {
          const round = getComputedStyle(el).borderRadius
          el.animate([{ clipPath: `inset(0 0 ${b.height - a.height}px 0 round ${round})` }, { clipPath: `inset(0 0 0 0 round ${round})` }], timing)
        }
      }
    })
    measure()
    watch()
    changes.observe(root, { childList: true, subtree: true })
    return () => {
      changes.disconnect()
      sizes.disconnect()
    }
  }, [box])
}
/**
 * A row as wide as what is in it goes over into its new width: its children with a `data-flip` name slide along, and one that is new
 * fades in. `shape` is what its width goes by: its text may be another one many times a second, and as long as before.
 */
export function useFitted(row: RefObject<HTMLElement | null>, shape: string): void {
  const last = useRef<{ width: number; at: Map<string, number> }>(undefined), move = useRef<Animation>(undefined)
  useLayoutEffect(() => {
    const el = row.current, was = last.current
    if (!el) return
    // while it is on its way it goes on from where it is
    const from = move.current?.playState === 'running' ? el.getBoundingClientRect().width : was?.width
    move.current?.cancel()
    const all = [...el.querySelectorAll<HTMLElement>('[data-flip]')], { width } = el.getBoundingClientRect()
    const at = new Map(all.map((c) => [c.dataset['flip']!, c.offsetLeft]))
    last.current = { width, at }
    if (!was || !from || !width || still()) return
    const timing = { duration: normal(), easing: easeMove() }
    if (from !== width) move.current = el.animate([{ width: `${from}px`, overflow: 'clip' }, { width: `${width}px`, overflow: 'clip' }], timing)
    for (const c of all) {
      const a = was.at.get(c.dataset['flip']!), b = c.offsetLeft
      if (a === undefined) c.animate([{ opacity: 0 }, { opacity: 1 }], { duration: normal(), easing: ease() })
      else if (a !== b) c.animate([{ translate: `${a - b}px` }, { translate: '0' }], timing)
    }
  }, [shape])
}
/**
 * The columns of a grid go over into their new widths as what is in them changes. `heads`: a cell of each column, which has its
 * width. One that gets another width as the grid itself does, with its window, just has it.
 */
export function useColumns(grid: RefObject<HTMLElement | null>, heads: RefObject<HTMLElement | null>, on: boolean): void {
  useLayoutEffect(() => {
    const el = grid.current, row = heads.current
    if (!on || !el || !row) return
    let was: { columns: string; width: number } | undefined, move: Animation | undefined
    const watch = new ResizeObserver(() => {
      // on its way: what changes meanwhile is seen once it is there
      if (move?.playState === 'running') return
      const now = { columns: getComputedStyle(el).gridTemplateColumns, width: el.clientWidth }
      if (was && was.width === now.width && was.columns !== now.columns && !still())
        move = el.animate([{ gridTemplateColumns: was.columns }, { gridTemplateColumns: now.columns }], { duration: normal(), easing: easeMove() })
      was = now
    })
    for (const cell of row.children) watch.observe(cell)
    return () => {
      watch.disconnect()
      move?.cancel()
    }
  }, [grid, heads, on])
}

// What folds

/** Opens and closes the height of an element; `done` once it is closed. The element is there throughout. */
export function useFold(box: RefObject<HTMLElement | null>, open: boolean, done: () => void): void {
  const last = useRef(open)
  const end = useRef(done)
  useEffect(() => { end.current = done })
  useLayoutEffect(() => {
    const el = box.current
    if (!el || last.current === open) return
    const from = el.getAnimations().length ? el.offsetHeight : open ? 0 : el.scrollHeight
    last.current = open
    for (const a of el.getAnimations()) a.cancel()
    if (still()) return open ? undefined : end.current()
    el.style.overflow = 'clip' // only now: it would cut off the focus ring of what is in it
    const move = el.animate([{ height: `${from}px`, opacity: open ? 0 : 1 }, { height: `${open ? el.scrollHeight : 0}px`, opacity: open ? 1 : 0 }], { duration: normal() * (open ? 1 : .82), easing: easeMove(), fill: open ? 'none' : 'forwards' })
    move.finished.then(() => {
      el.style.overflow = ''
      if (!open) end.current()
    }, () => undefined)
  }, [box, open])
}

// What pushes the page over

/**
 * Brings a panel in from an edge and takes it out again, `done` once it is out of sight. It moves by its margin, which makes the
 * room beside it follow: the page is pushed, not covered. The map and the HUD size themselves in the same frame (MapView.tsx, Hud.tsx).
 */
export function usePush(box: RefObject<HTMLElement | null>, open: boolean, done: () => void, edge: 'Right' | 'Left' | 'Top' | 'Bottom' = 'Right', on = true): void {
  // one that is open from the start is there at once
  const last = useRef(open)
  const end = useRef(done)
  useEffect(() => { end.current = done })
  useLayoutEffect(() => {
    const el = box.current
    if (!el || last.current === open) return
    last.current = open
    if (!on) return
    const margin = `margin${edge}` as const
    const out = `${-(edge === 'Right' || edge === 'Left' ? el.offsetWidth : el.offsetHeight)}px`
    const from = el.getAnimations().length ? getComputedStyle(el)[margin] : open ? out : '0px'
    for (const a of el.getAnimations()) a.cancel()
    if (still()) return open ? undefined : end.current()
    const move = el.animate([{ [margin]: from }, { [margin]: open ? '0px' : out }], { duration: long() * (open ? 1 : .81), easing: easeMove(), fill: open ? 'none' : 'forwards' })
    if (!open) move.finished.then(() => end.current(), () => undefined)
  }, [box, open, edge, on])
}

// What lies over the page

/**
 * Brings something in over the page from the side it stands at, and takes it out again, `done` once it is out of sight. The page
 * stays as it is.
 */
export function useSlide(box: RefObject<HTMLElement | null>, open: boolean, done: () => void, on = true): void {
  // one that is open from the start is there at once
  const last = useRef(open)
  const end = useRef(done)
  useEffect(() => { end.current = done })
  useLayoutEffect(() => {
    const el = box.current
    if (!el || last.current === open) return
    last.current = open
    if (!on) return
    const was = getComputedStyle(el), out = { translate: '100% 0', opacity: 0.3 }, there = { translate: '0 0', opacity: 1 }
    const from = el.getAnimations().length ? { translate: was.translate, opacity: Number(was.opacity) } : open ? out : there
    for (const a of el.getAnimations()) a.cancel()
    if (still()) return open ? undefined : end.current()
    const move = el.animate([from, open ? there : out], { duration: open ? long() : normal(), easing: easeMove(), fill: open ? 'none' : 'forwards' })
    if (!open) move.finished.then(() => end.current(), () => undefined)
  }, [box, open, on])
}
/** A panel at the window's right edge, by what the theme has it do. */
export function usePanel(box: RefObject<HTMLElement | null>, open: boolean, done: () => void, mode: 'push' | 'overlay'): void {
  usePush(box, open, done, 'Right', mode === 'push')
  useSlide(box, open, done, mode === 'overlay')
}

// What stays while it leaves

/**
 * Whether what opens and closes is still there: true as soon as `open` is, and after it closes until `gone` is called, by the end
 * of its animation (useFold, usePush, usePanel) or a timer. `gone` is the same function on every render.
 */
export function useStay(open: boolean): [there: boolean, gone: () => void] {
  const [there, setThere] = useState(open)
  if (open && !there) setThere(true)
  const gone = useCallback(() => setThere(false), [])
  return [open || there, gone]
}
/** True while `on`, and for `ms` after it goes off: what fades out stays drawn as it does. At once when `ms` is 0 or less. */
export function useLinger(on: boolean, ms: number): boolean {
  const [there, gone] = useStay(on)
  useEffect(() => {
    if (on || !there) return
    if (ms <= 0) return gone()
    const timer = setTimeout(gone, ms)
    return () => clearTimeout(timer)
  }, [on, there, ms, gone])
  // with no time to stay, gone on the render it goes off, not the one after
  return there && (on || ms > 0)
}

/** One of a row's names: there, or new, or gone and on its way out of sight */
export interface Coming { name: string; is?: 'new' | 'gone' }
/** A row after its names changed: those that went stay where they were. */
export function comings(was: readonly Coming[], names: readonly string[]): Coming[] {
  const before = new Map(was.map((x) => [x.name, x]))
  const row = names.map((name): Coming => {
    const x = before.get(name)
    return x && x.is !== 'gone' ? x : { name, is: 'new' }
  })
  was.forEach(({ name }, i) => {
    if (!names.includes(name)) row.splice(i === 0 ? 0 : row.findIndex((r) => r.name === was[i - 1]!.name) + 1, 0, { name, is: 'gone' })
  })
  return row
}
/** The names of a row, and for as long as a movement takes those that went too: for a style that opens the room of a new one and closes that of a gone one. Those that are there at first are not new. */
export function useComings(names: readonly string[]): readonly Coming[] {
  const key = names.join('\n'), [row, setRow] = useState(() => ({ key, all: names.map((name): Coming => ({ name })) }))
  if (row.key !== key) setRow({ key, all: comings(row.all, names) })
  useEffect(() => {
    if (!row.all.some((x) => x.is)) return
    const timer = setTimeout(() => setRow((r) => ({ ...r, all: r.all.filter((x) => x.is !== 'gone').map(({ name }) => ({ name })) })), still() ? 0 : normal() + 80)
    return () => clearTimeout(timer)
  }, [row])
  return row.all
}

// The theme

/** Changes every color at once, the new ones spreading from the last press. `change` is always run, whatever can be shown. */
export function spread(change: () => void): void {
  const from = lastPress()
  if (still() || !from || !('startViewTransition' in document)) return change() // Safari before 18
  const far = Math.hypot(Math.max(from.x, innerWidth - from.x), Math.max(from.y, innerHeight - from.y))
  const view = document.startViewTransition(change)
  view.ready.then(() => {
    document.documentElement.animate(
      { clipPath: [`circle(0 at ${from.x}px ${from.y}px)`, `circle(${far}px at ${from.x}px ${from.y}px)`] },
      { duration: long() * 1.4, easing: ease(), pseudoElement: '::view-transition-new(root)' },
    )
  }).catch(() => undefined) // a window that cannot show it has the colors all the same
  view.finished.catch(() => undefined)
}

// The screens

/** Whether one screen can give way to another with both in sight: the browser keeps a picture of the one that leaves. */
export const turns = (): boolean => !still() && 'startViewTransition' in document
let turned = 0
/**
 * One screen gives way to another: the one that leaves falls back and fades as a picture of itself, and the one that comes rises
 * into its place from the end of the list of screens it stands at (`way`). The movement is in motion.css, by `data-turn` on the
 * root, and by `data-turn-kind`, the way it is done (Page transitions). `change` puts the new one in the other's place; it is
 * always run, and at once where nothing can move.
 */
export function turn(way: 'up' | 'down', kind: string, change: () => void): void {
  if (!turns()) return change()
  const root = document.documentElement, id = ++turned
  root.dataset['turn'] = way
  root.dataset['turnKind'] = kind
  // one that another overtakes ends with it, and leaves the way to that one
  const done = () => {
    if (id !== turned) return
    delete root.dataset['turn']
    delete root.dataset['turnKind']
  }
  document.startViewTransition(() => flushSync(change)).finished.then(done, done)
}

// How far a job is

/** how soon the bar is where the job is: at a steady pace it runs 2 / PACE seconds behind */
const PACE = 10
/**
 * Fills a bar's mark to `percent`; undefined leaves it to the style, for a job that can't tell. What a job tells comes in
 * bursts and in whole numbers, many times a second, so it goes after the newest one at a speed that it keeps from one to the
 * next. (A transition would be started over by each, and stand still.) A lower number is another part of the job: there at once.
 */
export function useFill(mark: RefObject<HTMLElement | null>, percent: number | undefined, glide: boolean): void {
  const state = useRef({ at: NaN, to: 0, speed: 0, time: 0, frame: 0 })
  useLayoutEffect(() => {
    const el = mark.current, s = state.current
    if (!el) return
    const put = (at: number) => {
      s.at = at
      el.style.transform = `translateX(${at - 100}%)`
    }
    const stop = () => {
      cancelAnimationFrame(s.frame)
      s.frame = s.speed = 0
    }
    if (percent === undefined) {
      stop()
      s.at = NaN
      el.style.transform = ''
      return
    }
    s.to = percent
    // (the first number is not above NaN)
    if (!glide || still() || !(percent >= s.at)) {
      stop()
      put(percent)
      return
    }
    if (s.frame) return
    const step = (now: number) => {
      const dt = Math.max(0, Math.min(50, now - s.time)) / 1000
      s.time = now
      // a spring that doesn't swing past where it goes
      s.speed += (PACE * PACE * (s.to - s.at) - 2 * PACE * s.speed) * dt
      const at = s.at + s.speed * dt
      if (s.to - at < 0.05) {
        stop()
        put(s.to)
        return
      }
      put(at)
      s.frame = requestAnimationFrame(step)
    }
    s.time = performance.now()
    s.frame = requestAnimationFrame(step)
  }, [mark, percent, glide])
  useLayoutEffect(() => {
    const s = state.current
    return () => {
      cancelAnimationFrame(s.frame)
      s.frame = s.speed = 0
    }
  }, [])
}
