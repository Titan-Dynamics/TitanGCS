import { useEffect } from 'react'
import { useMap } from '../../map/MapView.tsx'
import type { Box } from '../layout/model.ts'
import { GAP, PAD, placeCorners, type Parts, type Places } from './clearance.ts'
import { useMapEdges } from './edges.ts'

const boxOf = (e: HTMLElement): Box => ({ x: e.offsetLeft, y: e.offsetTop, w: e.offsetWidth, h: e.offsetHeight })
/** How wide a line is with all of it side by side, also while it goes on under itself. */
const wideOf = (line: HTMLElement): number => [...line.children].reduce((sum, c) => {
  const s = getComputedStyle(c)
  return sum + parseFloat(s.width) + parseFloat(s.marginLeft) + parseFloat(s.marginRight) + GAP
}, -GAP)
/**
 * The radar where its style puts it (airspace.css), and not on its way there: `right` of it is the zoom's bar. Its sizes are
 * those of the style, which can't be read while it goes from one to another.
 */
function radarBox(e: HTMLElement, w: number, h: number, bar: boolean, strip: boolean): { box: Box; top: boolean } {
  const top = e.classList.contains('top')
  if (e.classList.contains('large')) return { box: { x: w / 2, y: top ? PAD : h / 2, w: w / 2 - PAD, h: h / 2 - PAD }, top }
  const side = Math.min(184, Math.max(120, w * 0.24))
  return { box: { x: w - (bar ? 60 : PAD) - side, y: top ? (strip ? 56 : PAD) : h - (w <= 870 ? 40 : 28) - side, w: side, h: side }, top }
}
const moved = (e: HTMLElement | null, by: { x: number; y: number } | undefined): void => { if (e) e.style.translate = by && (by.x || by.y) ? `${by.x}px ${by.y}px` : '' }
const edge = (e: HTMLElement | null, at: Partial<Record<'left' | 'right' | 'top' | 'bottom', number>> | undefined): void => {
  if (e) for (const side of ['left', 'right', 'top', 'bottom'] as const) e.style[side] = at?.[side] === undefined ? '' : `${at[side]}px`
}

/** Keeps the map's own parts clear of what floats over it (clearance.ts). It draws nothing: the parts are moved where they are. */
export function Corners() {
  const map = useMap()
  useEffect(() => {
    const root = map.getContainer().closest<HTMLElement>('.map')!, find = (what: string) => root.querySelector<HTMLElement>(what)
    let frame = 0
    const sizes = new ResizeObserver(() => later())
    const place = () => {
      frame = 0
      const top = find('.over>.fly-top'), strip = find('.over>.fly-top>.fly-progress'), line = find('.fly-view'), where = find('.over>.fly-where'), credit = find('.credit')
      const bar = find('.over>.fly-free.over.on .zoom'), radar = find('.over>.radar.on'), w = root.clientWidth, h = root.clientHeight
      for (const e of [root, top, line, ...(line?.children ?? []), where, credit]) if (e) sizes.observe(e)
      if (!w || !h) return
      const wide = line ? wideOf(line) : 0
      if (line && useMapEdges.getState().controls !== Math.round(wide)) useMapEdges.setState({ controls: Math.round(wide) })
      const at = radar && !radar.classList.contains('held') ? radarBox(radar, w, h, bar !== null, strip !== null) : undefined
      const parts: Parts = {
        // what is left of the line for the zoom's bar: fly.css
        ...(top && line && { top: { h: top.offsetHeight, need: wide + 44, strip: strip?.offsetHeight ?? 0, line: { w: line.offsetWidth, h: line.offsetHeight } } }),
        rail: bar !== null, ...(where && { where: boxOf(where) }), ...(credit?.textContent && { credit: boxOf(credit) }), ...(at && { radar: at.box, radarTop: at.top }),
      }
      const to: Places | undefined = placeCorners(parts, Object.values(useMapEdges.getState().covers).flat(), { w, h })
      edge(top, to?.top)
      edge(find('.over>.fly-free.over .zoom'), bar ? to?.rail : undefined)
      moved(where, to?.where)
      moved(credit, to?.credit)
      moved(find('.over>.radar'), to?.radar)
    }
    const later = () => { frame ||= requestAnimationFrame(place) }
    // the strip and the radar come and go, and the radar is made large, dragged and let go
    const parts = new MutationObserver(later), over = find('.over')
    if (over) parts.observe(over, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] })
    const ends = (e: TransitionEvent) => { if (/^(left|right|top|bottom|width|height|grid-template-columns)$/.test(e.propertyName)) later() }
    root.addEventListener('transitionend', ends)
    const off = useMapEdges.subscribe((s, was) => { if (s.covers !== was.covers) later() })
    place()
    return () => {
      off()
      sizes.disconnect()
      parts.disconnect()
      root.removeEventListener('transitionend', ends)
      cancelAnimationFrame(frame)
    }
  }, [map])
  return null
}
