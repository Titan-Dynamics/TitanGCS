import { useEffect, useMemo, useRef } from 'react'
import type { MissionItem } from '@tgcs/core/mission/item.ts'
import { MAV_FRAME } from '@tgcs/core/mavlink/generated/enums.ts'
import { ALT_MODES, altModeOf, followsTerrain } from '@tgcs/core/mission/items.ts'
import { missionOverlay } from '@tgcs/core/mission/overlay.ts'
import type { VehicleClass } from '@tgcs/core/state/current-state.ts'
import { unitText } from '@tgcs/core/util/units.ts'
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
import { useMission, useVisited } from '../MissionProgress.tsx'
import { goToWaypoint } from './commands.tsx'
import { token } from '../../theme/tokens.ts'

const useRadius = (names: [string, string]): number => {
  const [a, b] = [useParam(names[0])?.value, useParam(names[1])?.value]
  return a ?? b ?? 0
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
  // Only in Auto is a waypoint being flown to (TP MissionProgress.cs, as the strip in the top bar): in another mode the vehicle still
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
