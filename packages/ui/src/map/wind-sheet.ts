/**
 * The wind on the flat map of Limited (quality.ts): the same lines (wind-layer.ts) on a sheet of their own, over the map's picture and
 * under its markers. They move all the time, and as a layer of the map they had all of it drawn again with them.
 */
import type { Map as GlMap } from 'maplibre-gl'
import { WebGLRenderer } from 'three'
import { pixelRatio } from '../stores/form.ts'
import { cancelFrame, nextFrame } from './pace.ts'
import { sceneOf } from './scene3d.ts'
import { mapSight } from './sight.ts'
import { windLayer, type WindLines } from './wind-layer.ts'

export function windSheet(map: GlMap): WindLines {
  const canvas = Object.assign(document.createElement('canvas'), { className: 'canvas' }), sight = mapSight(map)
  canvas.dataset['part'] = 'wind'
  map.getCanvas().after(canvas)
  let renderer: WebGLRenderer | undefined, size = '', frame = 0, due = false
  const draw = () => {
    due = false
    const { main } = sceneOf(map), { clientWidth: w, clientHeight: h } = map.getCanvas(), ratio = pixelRatio()
    if (!renderer || !main || !w || !h) return
    if (size !== (size = `${w} ${h} ${ratio}`)) renderer.setDrawingBufferSize(w, h, ratio)
    layer.draw(renderer, main)
  }
  // Once in a frame, at its very end: a map that moves is drawn in it before, and the lines are where its picture has the ground.
  const drawn = () => {
    if (due) return
    due = true
    queueMicrotask(draw)
  }
  // not while the map is out of sight: it is drawn as it is back, and the lines go on with it
  const layer = windLayer(map, 'wind', () => {
    if (!frame && sight.shown()) frame = nextFrame(() => {
      frame = 0
      drawn()
    })
  })
  map.on('render', drawn)
  return {
    show(wind, height) {
      // as there is some: a sheet without costs nothing
      if (!renderer) {
        renderer = new WebGLRenderer({ canvas, alpha: true, depth: false, antialias: false })
        // as the map's own (scene3d.ts rendererOf)
        renderer.debug.checkShaderErrors = false
      }
      layer.show(wind, height)
    },
    remove() {
      cancelFrame(frame)
      map.off('render', drawn)
      layer.onRemove()
      renderer?.dispose()
      renderer?.forceContextLoss()
      renderer = undefined
      canvas.remove()
    },
  }
}
