import './maps.css'
import { useEffect, useMemo, useState } from 'react'
import type { MapArea, MapProvider } from '@tgcs/core/api/services.ts'
import { Button, Dialog, Field, KeyValue, Labeled, NumberField, showError, showMessage, Slider, withProgress } from '../../components/index.ts'
import { ask } from '../../components/dialogs.tsx'
import { fit, missingTerrain, useMapArea, viewArea } from '../../map/area.ts'
import { AreaBox } from '../../map/AreaSelect.tsx'
import { placeOf } from '../../map/camera.ts'
import { MapView, pickProvider, useMap, useProviders, ZoomRail } from '../../map/MapView.tsx'
import { firstPlace } from '../../sitl/locations.ts'
import { readSetting, services, useSetting } from '../../stores/index.ts'
import { areaName, defaultMaxZoom, formatSize, plural, sizeText, spaced } from './text.ts'

interface Choice { name: string; area: MapArea; minZoom: number; maxZoom: number; provider: string }
interface Place { lat: number; lng: number }
/** the zoom its map opens at, as everyone counts it */
const OPENS = 15
let asking = false

/** Downloads the area a map of its own shows, which opens where the map on the screen is, or at the area picked on that one. */
export async function downloadArea(): Promise<void> {
  if (asking) return
  asking = true
  try {
    const { map, selected } = useMapArea.getState()
    // with none on the screen, where the last one was left
    const at = map ? placeOf(map) : { lat: readSetting('maplast_lat', firstPlace.Lat), lng: readSetting('maplast_lng', firstPlace.Lng) }
    const c = await ask<Choice | null>((done) => <Ask at={{ lat: at.lat, lng: at.lng }} picked={selected} done={done} />)
    if (!c) return
    const r = await withProgress('Downloading map', (w) => services.call('offline.download', c, w))
    const failed = r.failed ? ` ${plural(r.failed, 'tile')} could not be fetched; downloading the area again asks for those only.` : ''
    if (r.cancelled) await showMessage('Offline Maps', `Download cancelled after ${plural(r.fetched, 'tile')}. ${r.area ? 'The zooms that were finished are in the list.' : 'The tiles stay in the map cache.'}`)
    else if (r.failed || !r.area) await showMessage('Offline Maps', `${plural(r.fetched, 'tile')} on disk.${failed}`)
  } catch (e) {
    await showError('Offline Maps', e)
  } finally {
    asking = false
  }
}

interface AskProps { at: Place; picked: MapArea | undefined; done(c: Choice | null): void }
function Ask(props: AskProps) {
  const providers = useProviders()
  const [type] = useSetting('MapType', '')
  const p = pickProvider(providers, type)
  return p ? <Area key={p.id} p={p} {...props} /> : null
}

/** What the map shows is the area. One that was picked is it until the map is moved from there. */
function InView({ picked, onArea }: { picked: MapArea | undefined; onArea(a: MapArea): void }) {
  const map = useMap()
  useEffect(() => {
    if (picked) fit(map, picked, false)
    const from = map.getCenter(), zoom = map.getZoom()
    let still = picked !== undefined
    const take = () => {
      const { lat, lng } = map.getCenter()
      // the map says so too as it takes its size, which moves nothing
      still &&= Math.abs(lat - from.lat) < 1e-9 && Math.abs(lng - from.lng) < 1e-9 && Math.abs(map.getZoom() - zoom) < 1e-6
      onArea(still && picked ? picked : viewArea(map))
    }
    take()
    map.on('moveend', take)
    return () => { map.off('moveend', take) }
  }, [map, picked, onArea])
  return null
}

function Area({ p, at, picked, done }: AskProps & { p: MapProvider }) {
  const first = p.downloadZooms?.minZoom ?? Math.max(p.minZoom ?? 0, 1)
  const last = p.downloadZooms?.maxZoom ?? Math.min(p.maxZoom, 24)
  const [area, setArea] = useState(picked)
  const suggested = useMemo(() => (area ? areaName(area) : ''), [area])
  // until one is typed the name is the place's, which goes with the map
  const [typed, setName] = useState<string>()
  const name = typed ?? suggested
  const [counted, setCounted] = useState<{ area: MapArea; zooms: { zoom: number; tiles: number }[] }>()
  const [min, setMin] = useState(first)
  // the estimate only suggests one: it can come after the user has chosen
  const [highest, setMax] = useState<number>()
  const max = Math.max(min, highest ?? (counted ? defaultMaxZoom(counted.zooms) : last))
  const [terrain, setTerrain] = useState(false)
  const [error, setError] = useState<string>()
  useEffect(() => {
    if (!area) return
    let gone = false
    services.call('tiles.estimate', { provider: p.id, area, minZoom: first, maxZoom: last }).then(({ zooms }) => {
      if (gone) return
      setCounted({ area, zooms })
      setError(undefined)
    }, (e: unknown) => { if (!gone) setError(String(e)) })
    missingTerrain(area).then((m) => { if (!gone) setTerrain(m.length > 0) }, () => undefined)
    return () => { gone = true }
  }, [p.id, area, first, last])
  // a hybrid is two pictures a tile
  const tiles = (counted?.zooms ?? []).reduce((n, z) => n + (z.zoom >= min && z.zoom <= max ? z.tiles : 0), 0) * Math.max(1, (p.layers ?? []).length)
  const offline = readSetting('offline', false) || readSetting('mapCache', 'ServerAndCache') !== 'ServerAndCache'
  const why = offline ? 'Map Access allows no downloads.' : p.configured === false || !p.layers?.length ? `${p.name} has no server to download from.` : undefined
  // what was counted is what is downloaded, also right after the map was moved
  const ready = area !== undefined && counted?.area === area && why === undefined
  const go = () => { if (ready) done({ name: name.trim() || suggested, area, minZoom: min, maxZoom: max, provider: p.id }) }
  const zoomRow = (label: string, value: number, set: (z: number) => void, from: number, to: number) => (
    <Labeled label={label}>
      <div className="fx g12">
        <div className="grow"><Slider label={label} value={value} min={first} max={last} onChange={(z) => set(Math.min(to, Math.max(from, z)))} /></div>
        <NumberField value={value} min={from} max={to} step={1} decimals={0} width={76} aria-label={label} onChange={set} />
      </div>
    </Labeled>
  )
  return (
    <Dialog title="Download map area" width={960} onClose={() => done(null)} footer={<>
      <Button variant="primary" disabled={!ready} onClick={go}>Download</Button><Button onClick={() => done(null)}>Cancel</Button>
    </>}>
      <div className="download-area">
        <div className="of-area"><MapView provider={p.id} opens={{ ...at, zoom: OPENS }} label="Area to download">
          <InView picked={picked} onArea={setArea} />
          <AreaBox area={area === picked ? picked : undefined} />
          <div className="over"><ZoomRail /></div>
        </MapView></div>
        <div className="col g12">
          <Labeled label="Name">
            <Field value={name} onChange={setName} aria-label="Name" autoFocus onKeyDown={(e) => { if (e.key === 'Enter') go() }} />
          </Labeled>
          {zoomRow('Lowest zoom', min, setMin, first, max)}
          {zoomRow('Highest zoom', max, setMax, min, last)}
          <KeyValue name="Map" value={p.name} />
          <KeyValue name="Size" value={area && sizeText(area)} />
          <KeyValue name="Tiles" value={counted && `${spaced(tiles)}, about ${formatSize(tiles * 15_000)}`} />
          {p.bulkDiscouraged && <p className="s12 yl">{p.name} does not allow bulk downloads.</p>}
          {terrain && <p className="s12 t2">No terrain heights here yet: look over the area while online.</p>}
          {(why ?? error) && <p className="rd" role="alert">{why ?? error}</p>}
        </div>
      </div>
    </Dialog>
  )
}
