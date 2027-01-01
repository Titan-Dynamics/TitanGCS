import { useEffect, useMemo, useRef } from 'react'
import { missionLegs } from '@tgcs/core/mission/estimate.ts'
import type { MissionItem } from '@tgcs/core/mission/item.ts'
import { MAV_FRAME } from '@tgcs/core/mavlink/generated/enums.ts'
import { ALT_MODES, altModeOf, followsTerrain } from '@tgcs/core/mission/items.ts'
import type { LatLngAlt } from '@tgcs/core/mission/geodesy.ts'
import { missionOverlay } from '@tgcs/core/mission/overlay.ts'
import type { VehicleClass } from '@tgcs/core/state/current-state.ts'
import { unitText } from '@tgcs/core/util/units.ts'
import { cx } from '../../components/cx.ts'
import { FenceLayer, MapMarker, MissionLayer, RallyLayer, useMap } from '../../map/index.ts'
import { useMapMode } from '../../map/view-mode.ts'
import { useGround } from '../../map/heights.ts'
import { missionHeights, targetHeight, useHovers } from '../../map/MissionLayer.tsx'
import { glide } from '../../map/glide.ts'
import { lineAhead } from '../../map/path.ts'
import { linesFade } from '../../map/models/lines.ts'
import { baseOf, posesOf } from '../../map/poses.ts'
import { keys } from '../../map3d/settings.ts'
import { sceneOf, type Point3 } from '../../map/scene3d.ts'
import { readSetting, useField, useItems, useParam, useSelectedKey, useSelectedVehicle, useSetting, useUnits } from '../../stores/index.ts'
import { isLevel } from '../../stores/vehicles.ts'
import { goToWaypoint } from './commands.tsx'
import { token } from '../../theme/tokens.ts'

const nowhere: LatLngAlt = { lat: 0, lng: 0, alt: 0 }
/** The vehicle's mission: its home, and its items with waypoint 1 first. */
function useMission(): { home: LatLngAlt | undefined; items: MissionItem[] } {
  const known = useItems(0)
  const own = useField<LatLngAlt>('HomeLocation', nowhere), planned = useField<LatLngAlt>('PlannedHomeLocation', nowhere)
  return useMemo(() => {
    const first = known.find((k) => k.seq === 0)?.item
    // TP: the vehicle's home, or before it has one, the mission's
    const home = [own, first, planned].find((h) => h && (h.lat !== 0 || h.lng !== 0))
    return { home: home && { lat: home.lat, lng: home.lng, alt: home.alt }, items: known.filter((k) => k.seq > 0).map((k) => k.item) }
  }, [known, own, planned])
}
const useRadius = (names: [string, string]): number => {
  const [a, b] = [useParam(names[0])?.value, useParam(names[1])?.value]
  return a ?? b ?? 0
}

/** The waypoints the selected vehicle has been to, by their numbers. */
function useVisited(): ReadonlySet<number> {
  const list = useSelectedVehicle()?.visited?.join() ?? ''
  return useMemo(() => new Set(list ? list.split(',').map(Number) : []), [list])
}

/** The vehicle's mission, fence, rally points and where Guided takes it. TP FlightData.cs mainloop, WPOverlay2.cs. */
export function MissionOnMap() {
  const { home, items } = useMission()
  const fence = useItems(1), rally = useItems(2)
  const vehicleClass = useField<VehicleClass>('vehicleClass', 'Copter')
  const wpno = useField('wpno', 0), mode = useField('mode', '')
  const visited = useVisited()
  const units = useUnits()
  const [click] = useSetting('Map2D_ClickWaypointGoThere', true)
  const copterRadius = useRadius(['WP_RADIUS_M', 'WPNAV_RADIUS'])
  const planeRadius = useRadius(['WP_RADIUS', 'WP_RADIUS'])
  const metric = useParam('WP_RADIUS_M') !== undefined
  // WPNAV_RADIUS is in centimeters, the others in meters
  const wpRadius = vehicleClass === 'Copter' ? (metric ? copterRadius : copterRadius / 100) : planeRadius
  const loiterRadius = useRadius(['WP_LOITER_RAD', 'WP_LOITER_RAD'])
  const hovers = useHovers()
  const overlay = useMemo(() => missionOverlay(home, items, { vehicle: vehicleClass, wpRadius, loiterRadius, units, hovers }), [home, items, vehicleClass, wpRadius, loiterRadius, units, hovers])
  const fenceItems = useMemo(() => fence.map((f) => f.item), [fence]), rallyItems = useMemo(() => rally.map((r) => r.item), [rally])
  // a rover's or a boat's is on the ground, whatever altitude went with it
  const selected = useSelectedVehicle(), guided = selected?.guided, level = isLevel(selected)
  const target = useMemo(() => {
    if (!guided || mode.toLowerCase() !== 'guided' || (guided.lat === 0 && guided.lng === 0)) return undefined
    return level ? { ...guided, alt: 0, frame: MAV_FRAME.GLOBAL_TERRAIN_ALT } : guided
  }, [guided, mode, level])
  const altitude = (i: MissionItem) => `Alt: ${unitText(units, 'alt', i.alt)}`
  // Only in Auto is a waypoint being flown to (TP MissionProgress.cs, as the strip over the map): in another mode the vehicle still
  // says a waypoint's number, and nothing here is drawn by it
  const flying = mode.toLowerCase() === 'auto' && wpno > 0, current = flying ? wpno : 0
  // The lines to where it is going start at the vehicle's height and end at the waypoint's, or at Guided's
  const map = useMap()
  const ground = useGround()
  const vehicle = useSelectedKey()
  const going = useMemo(() => {
    if (vehicle === undefined) return undefined
    const to = flying ? overlay.markers.find((m) => m.number === current) : undefined
    const height = to && missionHeights(overlay, ground).get(current)
    return {
      waypoint: to && height !== undefined ? { lat: to.lat, lng: to.lng, alt: height } : undefined,
      guided: target && { lat: target.lat, lng: target.lng, alt: targetHeight(target, baseOf(vehicle), ground) },
      // the heights above the ground, of those in the terrain's frame
      waypointAbove: to && followsTerrain(to.frame) ? to.alt : undefined,
      guidedAbove: target && followsTerrain(target.frame) ? target.alt : undefined,
      ground,
    }
  }, [vehicle, flying, overlay, current, ground, target])
  // Not in the view from the vehicle: they would start at the eye itself, where a line is no line. Given every frame, and drawn
  // only as they have moved (scene3d.ts set). Their ends go over to another place as the vehicle's own lines do: they are read as
  // they are then, as the lines would be gone for a moment each time they were made again
  const [view] = useMapMode()
  const ends = useRef(going)
  useEffect(() => { ends.current = going })
  useEffect(() => {
    if (vehicle === undefined || view === 'fpv') return
    const poses = posesOf(map), scene = sceneOf(map)
    const toWaypoint = lineAhead(), toGuided = lineAhead()
    let last = 0, waypoint: Point3 | undefined, guided: Point3 | undefined
    scene.clear('going', () => linesFade(map, vehicle))
    const off = poses.use((now) => {
      const p = poses.get(vehicle), to = ends.current, ms = readSetting(keys.smooth, true) ? now - last : Infinity
      last = now
      waypoint = to?.waypoint && glide(waypoint, to.waypoint, ms)
      guided = to?.guided && glide(guided, to.guided, ms)
      // over the terrain once the end is there, and straight while it goes over to another place
      const above = (at: Point3, end: Point3 | undefined, height: number | undefined) => (at === end ? height : undefined)
      scene.set('going', p && to && (waypoint ?? guided) ? { lines: [
        ...(waypoint ? [{ path: toWaypoint(p, waypoint, above(waypoint, to.waypoint, to.waypointAbove), to.ground), color: token('map.route.active'), width: 3 }] : []),
        ...(guided ? [{ path: toGuided(p, guided, above(guided, to.guided, to.guidedAbove), to.ground), color: token('map.guided'), width: 3 }] : []),
      ] } : undefined)
    })
    return () => {
      off()
      scene.set('going', undefined)
      scene.clear('going', undefined)
    }
  }, [map, vehicle, view])
  // Guided's place stands on the ground under it as a waypoint does (MissionLayer.tsx), in every view
  const place = going?.guided
  useEffect(() => {
    const foot = place && ground(place)
    if (!place || foot === undefined || place.alt - foot <= 1) return
    const scene = sceneOf(map)
    scene.set('guided', { lines: [{ path: [place, { ...place, alt: foot }], color: token('map.guided'), width: 1.5, opacity: 0.45 }] })
    return () => { scene.set('guided', undefined) }
  }, [map, place, ground])
  return (
    <>
      <FenceLayer items={fenceItems} home={home} />
      <MissionLayer overlay={overlay} visited={visited} {...(flying && { current })} {...(click && { onClick: (n: number) => { if (n > 0) void goToWaypoint(n) } })} />
      <RallyLayer items={rallyItems} altitude={altitude} />
      {target && <MapMarker at={target} z={2} alt={going?.guided?.alt}><div className="wpm active" role="img" aria-label="Guided target" data-tip={level ? 'Guided Mode' : `Guided Mode\n${altitude(target)} ${ALT_MODES.find((m) => m.mode === altModeOf(target.frame))?.name ?? ''}`}>G</div></MapMarker>}
    </>
  )
}

/** The mission's waypoints along the top, with how far along it is. TP MissionProgress.cs: only in Auto is a leg under way. */
export function MissionProgressBar() {
  const { home, items } = useMission()
  const wpno = useField('wpno', 0), left = useField('wp_dist', 0), mode = useField('mode', '')
  const visited = useVisited()
  const unit = useUnits().dist
  const [shown] = useSetting('Map2D_ShowMissionProgress', true)
  const { legs, ends, along } = useMemo(() => missionLegs(home, items, wpno), [home, items, wpno])
  const total = legs.reduce((a, b) => a + b, 0)
  if (!shown || items.length === 0 || total === 0) return null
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
    <div className="pill fly-progress" data-part="mission-strip" role="progressbar" aria-label="Mission progress" aria-valuemin={0} aria-valuemax={Math.round(total)} aria-valuenow={Math.round(done)} aria-valuetext={`${text(done)} / ${text(total)}`}>
      <div className="line" data-part="mission-line">
        <i style={{ width: `${(done / total) * 100}%` }} />
        {points.map((at, i) => <b key={i} data-part="mission-mark" data-state={state(ends[i]!)} className={cx(state(ends[i]!), numbered.has(i) && 'num')} style={{ left: `${(at / total) * 100}%` }}>{numbered.has(i) && (ends[i] || 'H')}</b>)}
        {flying && <em data-part="mission-vehicle" style={{ left: `${(done / total) * 100}%` }} />}
      </div>
    </div>
  )
}
