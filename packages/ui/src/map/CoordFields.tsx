import { useState, type ClipboardEvent } from 'react'
import { Field, Labeled, NumberField, Segmented } from '../components/index.ts'
import { COORD_SYSTEMS, coordParts, isZone, placeOf, readPlace, type CoordParts, type CoordSystem } from './coords.ts'
import type { LngLat } from './MapView.tsx'

export interface CoordFieldsProps {
  /** where it is to begin with; without one it is empty */
  at?: LngLat | undefined
  /** where on the map it is asked for: its zone is there to begin with */
  near: LngLat
  system: CoordSystem
  onSystem(system: CoordSystem): void
  /** undefined while what is typed is no position */
  onChange(at: LngLat | undefined): void
  /** the window they are in starts here */
  first?: boolean
}
/** A position to type, in the coordinate system that is chosen. One that is pasted whole may be in any of them. */
export function CoordFields({ at, near, system, onSystem, onChange, first }: CoordFieldsProps) {
  // the last position there was, and what is typed over it: another system shows the position itself, to its last digit
  const [place, setPlace] = useState(at)
  const [typed, setTyped] = useState<CoordParts>()
  const parts = typed ?? coordParts(place, near), good = placeOf(parts, system) !== undefined
  const change = (some: Partial<CoordParts>) => {
    const next = { ...parts, ...some }, to = placeOf(next, system)
    setTyped(next)
    if (to) setPlace(to)
    onChange(to)
  }
  const choose = (s: CoordSystem) => {
    setTyped(undefined)
    onChange(place)
    onSystem(s)
  }
  const paste = (e: ClipboardEvent<HTMLElement>) => {
    const to = readPlace(e.clipboardData.getData('text')), box = e.target as HTMLElement
    if (!to) return
    e.preventDefault()
    // a number half typed is let go of first
    box.blur()
    setTyped(undefined)
    setPlace(to)
    onChange(to)
    box.focus()
  }
  const focus = first || undefined
  return (
    <>
      <Segmented look="card" label="Coordinates" value={system} onChange={choose} options={COORD_SYSTEMS.map((s) => ({ value: s, label: s }))} />
      <div className="fx g10 coords" onPaste={paste}>
        {system === 'GEO' && <>
          <Labeled label="Latitude"><NumberField value={parts.lat} onChange={(lat) => change({ lat })} min={-90} max={90} step={0.0001} decimals={7} onCard data-autofocus={focus} /></Labeled>
          <Labeled label="Longitude"><NumberField value={parts.lng} onChange={(lng) => change({ lng })} min={-180} max={180} step={0.0001} decimals={7} onCard /></Labeled>
        </>}
        {system === 'UTM' && <>
          <Labeled label="Zone" className="zone"><Field value={parts.zone} onChange={(zone) => change({ zone })} error={parts.zone && !isZone(parts.zone) ? 'A zone is 1 to 60 and a letter' : undefined} onCard /></Labeled>
          <Labeled label="Easting"><NumberField value={parts.x} onChange={(x) => change({ x })} min={100_000} max={900_000} decimals={3} onCard data-autofocus={focus} /></Labeled>
          <Labeled label="Northing"><NumberField value={parts.y} onChange={(y) => change({ y })} min={0} max={10_000_000} decimals={3} onCard /></Labeled>
        </>}
        {system === 'MGRS' && <Labeled label="MGRS"><Field value={parts.mgrs} onChange={(mgrs) => change({ mgrs })} error={parts.mgrs && !good ? 'Not an MGRS position' : undefined} onCard data-autofocus={focus} /></Labeled>}
      </div>
    </>
  )
}
