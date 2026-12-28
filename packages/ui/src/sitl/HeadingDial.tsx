import { useRef, type PointerEvent, type SyntheticEvent } from 'react'
import { headingTo } from './locations.ts'

/** From home to the arrow, in pixels. */
const REACH = 100
// the map, and home's own marker, would take these for a drag of theirs or a click on the map
const keep = (e: SyntheticEvent) => { e.stopPropagation() }

/** The heading as a line from home, with an arrow at its end to turn it by. By the maintainer, where TP asks for it. */
export function HeadingDial({ heading, onChange }: { heading: number; onChange: (heading: number) => void }) {
  const dial = useRef<HTMLDivElement>(null)
  const turn = (e: PointerEvent) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    const { left, top } = dial.current!.getBoundingClientRect()
    onChange(headingTo(e.clientX - left, e.clientY - top))
  }
  // the map is never turned, so the heading is the direction on the screen
  const a = (heading * Math.PI) / 180, x = Math.sin(a) * REACH, y = -Math.cos(a) * REACH
  return (
    <div ref={dial} className="sitl-dial">
      <svg aria-hidden="true">
        <circle r={REACH} />
        <line className="edge" x2={x} y2={y} />
        <line x2={x} y2={y} />
      </svg>
      <span className="sitl-turn" style={{ transform: `translate(${x}px, ${y}px) rotate(${heading}deg)` }} data-tip="Drag to turn the heading"
        onPointerDown={(e) => { if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId) }} onPointerMove={turn}
        onMouseDown={keep} onTouchStart={keep} onClick={keep} onDoubleClick={keep}>
        <svg aria-hidden="true" width="36" height="36" viewBox="-18 -18 36 36"><path d="M0-13 11 11 0 5-11 11Z" /></svg>
      </span>
    </div>
  )
}
