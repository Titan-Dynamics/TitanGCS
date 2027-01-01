/**
 * The vehicles on the flat map of Limited (quality.ts): a picture of each one's model from right above, made once, lying where the
 * vehicle is and turned to where it heads, and no other way. As large as its model is on the 2D map, and over the markers as
 * that is (ModelLayer.tsx). The window moves and turns it: the map is not drawn again for that.
 */
import { useEffect, useRef } from 'react'
import { pixelRatio } from '../stores/form.ts'
import { readSetting } from '../stores/index.ts'
import { pixelsPerMeter } from './eye.ts'
import { useMap } from './MapView.tsx'
import type { ModelOptions } from './ModelLayer.tsx'
import { leastNow, reachOf, spanOf, Vehicles } from './models/vehicles.ts'
import { posesOf } from './poses.ts'

/** seen from so near that it is larger than the least it is, its picture is made again twice as large, and so on, so many times */
const DOUBLED = 3

export function VehicleSprites({ options }: { options: ModelOptions }) {
  const map = useMap(), box = useRef<HTMLDivElement>(null), latest = useRef(options)
  useEffect(() => { latest.current = options })
  useEffect(() => {
    const over = box.current!, poses = posesOf(map), models = new Vehicles(map)
    /** the pictures made in the colors of now, by the model and their size; and each vehicle's own, which of those it is, and how it was put */
    const pictures = new Map<string, HTMLCanvasElement>(), sprites = new Map<string, { el: HTMLCanvasElement; of: string; style: string }>()
    let colors = ''
    const put = () => {
      const { scale, stlPath, selected, colors: { primary, secondary } } = latest.current, here = poses.all(), others = readSetting('GMapMarkerBase_InactiveStyle', 'Transparent')
      if (colors !== (colors = primary + secondary)) pictures.clear()
      for (const [key, { el }] of sprites) {
        if (here.some((p) => p.key === key)) continue
        el.remove()
        sprites.delete(key)
      }
      for (const p of here) {
        const shapes = models.shapes(p.name, latest.current)
        if (!shapes) continue
        const span = spanOf(shapes), least = leastNow() / span, k = Math.max((scale / 1000) * pixelsPerMeter(map, p), least), wide = 2 * reachOf(shapes)
        poses.spans.set(p.key, (span * scale) / 1000)
        const side = Math.ceil(wide * least * pixelRatio()) * 2 ** Math.min(DOUBLED, Math.ceil(Math.log2(k / least))), of = `${stlPath || p.name} ${side} ${colors}`
        let s = sprites.get(p.key)
        if (!s) {
          sprites.set(p.key, (s = { el: document.createElement('canvas'), of: '', style: '' }))
          Object.assign(s.el, { className: 'craft' }).dataset['part'] = 'vehicle'
          over.append(s.el)
        }
        if (s.of !== (s.of = of)) {
          const picture = pictures.get(of) ?? models.picture(shapes, latest.current, side)
          pictures.set(of, picture)
          Object.assign(s.el, { width: side, height: side }).getContext('2d')!.drawImage(picture, 0, 0)
        }
        const at = map.project([p.lng, p.lat]), on = p.key === selected, size = (wide * k).toFixed(1)
        const style = `width:${size}px;height:${size}px;z-index:${on ? 1 : 0};opacity:${on || others === 'Normal' ? 1 : 0.5};transform:translate(${at.x.toFixed(2)}px,${at.y.toFixed(2)}px) translate(-50%,-50%) rotate(${p.yaw.toFixed(1)}deg)`
        if (s.style !== (s.style = style)) s.el.style.cssText = style
      }
    }
    const off = poses.use(put)
    // with the map as it is drawn, so that a drag does not leave them a frame behind it: as VehicleLayer
    map.on('render', put)
    return () => {
      off()
      map.off('render', put)
      for (const { el } of sprites.values()) el.remove()
      models.dispose()
    }
  }, [map])
  // over the markers and under their texts, as the vehicles' numbers are (VehicleLayer.tsx); the mouse goes through it
  return <div ref={box} className="canvas" style={{ zIndex: 2 }} aria-hidden="true" />
}
