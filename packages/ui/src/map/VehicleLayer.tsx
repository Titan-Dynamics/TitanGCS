import { useEffect, useRef } from 'react'
import { leastNow } from './ModelLayer.tsx'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import { isPlaced } from '@tgcs/core/mission/geodesy.ts'
import { fastRef, useSelectedKey, useSetting, useVehicleList } from '../stores/index.ts'
import { useMap } from './MapView.tsx'
import { baseOf, posesOf } from './poses.ts'
import { project3 } from './scene3d.ts'
import { frameLoop, mapSight } from './sight.ts'
import { token, useTokens, type TokenName } from '../theme/tokens.ts'
import { pixelRatio } from '../stores/form.ts'

export const lineColors = { heading: 'map.vehicle.heading', bearing: 'map.vehicle.bearing', course: 'map.vehicle.course', target: 'map.vehicle.target', radius: 'map.vehicle.radius' } as const satisfies Record<string, TokenName>

/**
 * What is drawn over the map for the vehicles, each where it is on the screen at its height: its number, while several are
 * connected. The vehicle itself is a model in the map's own picture, with its lines (ModelLayer.tsx), of the STL file that Map
 * Settings names where there is one: TP's picture of one's own for it (custom_aircraft_icon, GMapMarkerCustom) is not here, by
 * the maintainer. The others are at half opacity, or as the selected one, by Other Vehicles in Map Settings.
 */
export function VehicleLayer() {
  const map = useMap()
  const canvas = useRef<HTMLCanvasElement>(null)
  const vehicles = useVehicleList()
  const selected = useSelectedKey()
  const [others] = useSetting('GMapMarkerBase_InactiveStyle', 'Transparent')

  useEffect(() => {
    const el = canvas.current!
    const ctx = el.getContext('2d')!
    const poses = posesOf(map), eases = poses.use()
    // with one vehicle there is no number to write: nothing is drawn, nor looked at each frame
    if (vehicles.length < 2) {
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, el.width, el.height)
      return eases
    }
    let last = '', tokens: object | undefined
    /** Where it is and points, eased as its model would be, or as it last said before the first of that. */
    const place = (v: VehicleInfo) => {
      const f = fastRef(v.key).current
      if (!f || !isPlaced(f)) return undefined
      const eased = poses.get(v.key)
      return eased ?? { lat: f.lat, lng: f.lng, alt: baseOf(v.key) + f.alt, yaw: f.yaw }
    }
    const draw = (v: VehicleInfo) => {
      const at = place(v), on = v.key === selected
      const p = at && project3(map, at)
      if (!at || !p) return
      ctx.save()
      ctx.translate(p.x, p.y)
      if (!on && others !== 'Normal') ctx.globalAlpha = 0.5
      if (vehicles.length > 1) {
        ctx.font = `700 12px ${token('font.body')}`
        ctx.textAlign = 'center'
        ctx.lineWidth = 3
        ctx.strokeStyle = token('map.halo')
        ctx.fillStyle = token(on ? 'map.vehicle.numberActive' : 'map.vehicle.number')
        // under the model, which is leastNow() across from above
        ctx.strokeText(String(v.sysid), 0, leastNow() / 2 + 18)
        ctx.fillText(String(v.sysid), 0, leastNow() / 2 + 18)
      }
      ctx.restore()
    }
    const paint = () => {
      const { clientWidth: w, clientHeight: h } = el
      const c = map.getCenter()
      const now = [w, h, c.lng, c.lat, map.getZoom(), map.getBearing(), map.getPitch(), map.getRoll(), map.getVerticalFieldOfView(), pixelRatio(), ...vehicles.map((v) => {
        const at = place(v)
        return at && `${at.lat},${at.lng},${at.alt.toFixed(1)},${at.yaw.toFixed(1)}`
      })].join()
      const { all } = useTokens.getState()
      if (now === last && all === tokens) return
      last = now
      tokens = all
      const dpr = pixelRatio()
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
        el.width = Math.round(w * dpr)
        el.height = Math.round(h * dpr)
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      // the selected one last, over the others
      for (const v of vehicles) if (v.key !== selected) draw(v)
      const mine = vehicles.find((v) => v.key === selected)
      if (mine) draw(mine)
    }
    // every frame while the map is in sight (sight.ts), and at once as it is back
    paint()
    const loop = frameLoop(mapSight(map), paint)
    // with the map as it is drawn, so that a drag does not leave them a frame behind it
    map.on('render', paint)
    return () => {
      eases()
      loop.stop()
      map.off('render', paint)
    }
  }, [map, vehicles, selected, others])
  return <canvas ref={canvas} className="canvas" style={{ zIndex: 2 }} aria-hidden="true" />
}
