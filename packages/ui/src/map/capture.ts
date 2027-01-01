/**
 * The map as it is shown, for a plugin with the map.read permission: where it is, and a picture of it. TP Plugin.cs
 * PluginHost FDGMapControl and FPGMapControl gave a plugin the FLY and PLAN maps themselves, whose ViewArea and ToImage
 * it could use; here a plugin has those two, of whichever of the two maps is on the screen.
 */
import type { Map as GlMap } from 'maplibre-gl'
import type { LatLng, MapCapture, MapView } from '@tgcs/plugins'
import { mercatorX, mercatorY } from '@tgcs/core/util/mercator.ts'

type Screen = MapView['screen']
const offered = new Map<GlMap, { screen: Screen; shown: () => boolean }>()

/** The FLY or PLAN map, while it is there; `shown` says whether its screen is the one open. Gives the offer back. */
export function offerMap(map: GlMap, screen: Screen, shown: () => boolean): () => void {
  offered.set(map, { screen, shown })
  return () => { offered.delete(map) }
}

/** The map that is on the screen: FLY's where both are, as on a second window; none while neither is open. */
export function mapInView(): { map: GlMap; screen: Screen } | undefined {
  const open = [...offered].filter(([map, o]) => o.shown() && map.getContainer().clientWidth > 0 && map.getContainer().checkVisibility())
  const [map, o] = open.find(([, o]) => o.screen === 'fly') ?? open[0] ?? []
  return map && o ? { map, screen: o.screen } : undefined
}

const at = (p: { lat: number; lng: number }): LatLng => ({ lat: p.lat, lng: p.lng })

/** Where `map` is; `width` and `height` are the picture's, which may be smaller than the map's own pixels. */
export function viewOf(map: GlMap, screen: Screen, width?: number, height?: number): MapView {
  const box = map.getContainer(), w = box.clientWidth, h = box.clientHeight
  return {
    screen, center: at(map.getCenter()), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch(),
    corners: [at(map.unproject([0, 0])), at(map.unproject([w, 0])), at(map.unproject([w, h])), at(map.unproject([0, h]))],
    width: width ?? w, height: height ?? h,
  }
}

/**
 * Whether so much of a globe (globe.ts) is in view that a place in the picture is no more where its corners say, in Web Mercator: off by
 * over a 200th of the way from the top left corner to the middle, halfway along it. Closer in a globe is as good as flat.
 */
export function isRound(map: GlMap): boolean {
  const { clientWidth: w, clientHeight: h } = map.getContainer(), put = (x: number, y: number) => { const p = map.unproject([x, y]); return { x: mercatorX(p.lng), y: mercatorY(p.lat) } }
  const a = put(0, 0), b = put(w, h), p = put(w / 4, h / 4)
  const off = Math.hypot(p.x - (a.x + (b.x - a.x) / 4), p.y - (a.y + (b.y - a.y) / 4))
  return !(off <= Math.hypot(b.x - a.x, b.y - a.y) / 400)
}

function shownMap(): { map: GlMap; screen: Screen } {
  const shown = mapInView()
  if (!shown) throw new Error('No map is shown: open FLY or PLAN')
  return shown
}

export function viewNow(): MapView {
  const { map, screen } = shownMap()
  return viewOf(map, screen)
}

/** Waits for `event` of `map`, up to `ms`; false if it did not come. */
function once(map: GlMap, event: 'idle' | 'render', ms: number, then?: () => void): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { map.off(event, on); resolve(false) }, ms)
    const on = () => {
      clearTimeout(timer)
      try { then?.(); resolve(true) } catch (e) { reject(e instanceof Error ? e : new Error(String(e))) }
    }
    map.once(event, on)
  })
}

export async function captureMap(o: { maxSize?: number; quality?: number } | undefined, signal: AbortSignal): Promise<MapCapture> {
  const maxSize = Math.round(Math.min(4096, Math.max(64, Number(o?.maxSize ?? 1280) || 1280)))
  const quality = Math.min(1, Math.max(0.3, Number(o?.quality ?? 0.85) || 0.85))
  const { map, screen } = shownMap()
  if (map.getPitch() > 0.5) throw new Error('The map is tilted: turn it back to 2D for a picture of it')
  if (isRound(map)) throw new Error('The map is zoomed out to a globe: zoom in for a picture of it')
  // what is still coming in, a few seconds at most: a picture of half the tiles is worse than a late one
  if (!map.areTilesLoaded()) await once(map, 'idle', 5000)
  signal.throwIfAborted()
  const canvas = map.getCanvas()
  const scale = Math.min(1, maxSize / Math.max(canvas.width, canvas.height))
  const out = document.createElement('canvas')
  out.width = Math.max(1, Math.round(canvas.width * scale))
  out.height = Math.max(1, Math.round(canvas.height * scale))
  // WebGL keeps no picture after a frame is shown (preserveDrawingBuffer, which costs every frame): it is copied as a frame ends
  const frame = once(map, 'render', 3000, () => { out.getContext('2d')?.drawImage(canvas, 0, 0, out.width, out.height) })
  map.triggerRepaint()
  if (!await frame) throw new Error('The map was not drawn')
  const view = viewOf(map, screen, out.width, out.height)
  const blob = await new Promise<Blob | null>((resolve) => { out.toBlob(resolve, 'image/jpeg', quality) })
  if (!blob) throw new Error('The picture of the map could not be made')
  return { view, image: new Uint8Array(await blob.arrayBuffer()), type: 'image/jpeg' }
}
