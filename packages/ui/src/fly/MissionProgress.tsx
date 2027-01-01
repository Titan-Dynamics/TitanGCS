import './mission-progress.css'
import { useMemo } from 'react'
import { missionLegs } from '@tgcs/core/mission/estimate.ts'
import type { LatLngAlt } from '@tgcs/core/mission/geodesy.ts'
import type { MissionItem } from '@tgcs/core/mission/item.ts'
import { cx } from '../components/cx.ts'
import { useField, useItems, useSelectedVehicle, useSetting, useUnits } from '../stores/index.ts'
import { useLinger } from '../theme/motion.ts'

/** how long it is there after it is turned off, to fade out, in ms: motion.normal, and a little more */
const LEAVES = 320
const nowhere: LatLngAlt = { lat: 0, lng: 0, alt: 0 }
/** The vehicle's mission: its home, and its items with waypoint 1 first. */
export function useMission(): { home: LatLngAlt | undefined; items: MissionItem[] } {
  const known = useItems(0)
  const own = useField<LatLngAlt>('HomeLocation', nowhere), planned = useField<LatLngAlt>('PlannedHomeLocation', nowhere)
  return useMemo(() => {
    const first = known.find((k) => k.seq === 0)?.item
    // TP: the vehicle's home, or before it has one, the mission's
    const home = [own, first, planned].find((h) => h && (h.lat !== 0 || h.lng !== 0))
    return { home: home && { lat: home.lat, lng: home.lng, alt: home.alt }, items: known.filter((k) => k.seq > 0).map((k) => k.item) }
  }, [known, own, planned])
}
/** The waypoints the selected vehicle has been to, by their numbers. */
export function useVisited(): ReadonlySet<number> {
  const list = useSelectedVehicle()?.visited?.join() ?? ''
  return useMemo(() => new Set(list ? list.split(',').map(Number) : []), [list])
}

/** whether it is there: on until turned off, in the top bar's menu, and on a phone in Map Settings */
export const MISSION_BAR = 'Map2D_ShowMissionProgress'
/** The mission's waypoints in a line, with how far along it is: in the top bar, and on a phone under it. TP MissionProgress.cs: only in Auto is a leg under way. */
export function MissionProgressBar() {
  const { home, items } = useMission()
  const wpno = useField('wpno', 0), left = useField('wp_dist', 0), mode = useField('mode', '')
  const visited = useVisited()
  const unit = useUnits().dist
  const [shown] = useSetting(MISSION_BAR, true), there = useLinger(shown, LEAVES)
  const { legs, ends, along } = useMemo(() => missionLegs(home, items, wpno), [home, items, wpno])
  const total = legs.reduce((a, b) => a + b, 0)
  if (!there || items.length === 0 || total === 0) return null
  const flying = mode.toLowerCase() === 'auto' && wpno > 0
  const starts = legs.map((_, i) => legs.slice(0, i + 1).reduce((a, b) => a + b, 0))
  // once it is over, as far as it came
  const done = flying ? Math.max(0, Math.min(total, along - left)) : Math.max(0, ...starts.filter((_, i) => visited.has(ends[i]!)))
  const state = (end: number) => (flying && end === wpno ? 'next' : visited.has(end) || (end === 0 && (flying || visited.size > 0)) ? 'done' : 'ahead')
  const text = (m: number) => {
    const d = m * unit.multiplier
    return unit.name === 'm' && d >= 10_000 ? `${(d / 1000).toFixed(1)} km` : `${d.toFixed(0)} ${unit.name}`
  }
  // more than fit are left out, not squeezed: the bar alone then
  const points = starts.length <= 24 ? starts : []
  // a point has its number where it doesn't lie on the one before
  const numbered = new Set<number>()
  points.reduce((before, at, i) => (at - before < total * 0.07 ? before : (numbered.add(i), at)), -total)
  return (
    <div className={cx('fly-progress', !shown && 'gone')} data-part="mission-strip" role="progressbar" aria-label="Mission progress" aria-valuemin={0} aria-valuemax={Math.round(total)} aria-valuenow={Math.round(done)} aria-valuetext={`${text(done)} / ${text(total)}`}>
      <div className="line" data-part="mission-line">
        <i style={{ width: `${(done / total) * 100}%` }} />
        {points.map((at, i) => <b key={i} data-part="mission-mark" data-state={state(ends[i]!)} className={cx(state(ends[i]!), numbered.has(i) && 'num')} style={{ left: `${(at / total) * 100}%` }}>{numbered.has(i) && (ends[i] || 'H')}</b>)}
        {flying && <em data-part="mission-vehicle" style={{ left: `${(done / total) * 100}%` }} />}
      </div>
    </div>
  )
}
