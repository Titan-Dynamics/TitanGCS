import './sitl.css'
import type { Map as GlMap } from 'maplibre-gl'
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { unitText } from '@tgcs/core/util/units.ts'
import { Button, Card, Checkbox, Combobox, confirm, cx, Field, KeyValue, NumberField, ProgressBar, prompt, Segmented, Select, Tabs, Tiles } from '../components/index.ts'
import { MapMarker, MapView, NorthButton, Scale, TiltButton, useMap, ZoomRail, type LngLat } from '../map/index.ts'
import { WherePill } from '../map/WherePill.tsx'
import { useGround } from '../map/heights.ts'
import { MapType } from '../map/MapType.tsx'
import { HomeMark } from '../map/MissionLayer.tsx'
import { askPlace } from '../map/find.ts'
import { swipeTo } from '../map/swipe.ts'
import { useShortcut } from '../shell/shortcuts.ts'
import { useTouchBarButtons } from '../shell/touch-bar.ts'
import { services, useSetting, useUnits } from '../stores/index.ts'
import { quadPlanePicture, subPicture } from '../theme/vehicle-pictures.tsx'
import { cameraAtStart, CameraCard, CameraOptionsCard } from './CameraCard.tsx'
import { clearStorage } from '../storage/clear.ts'
import { HeadingDial } from './HeadingDial.tsx'
import { useSitlHome } from './home.ts'
import { OptionCard } from './OptionCard.tsx'
import { RadioOptionsCard, radioAtStart } from './RadioCard.tsx'
import { addPlace, allPlaces, builtInPlaces, checkName, firstPlace, parsePlaces, placeAt } from './locations.ts'
import { SpeedCard } from './SpeedCard.tsx'
import { releases, STABLE, startSwarm, startVehicle, stopSitl, useSitl, type SitlVehicle } from './run.ts'
import { Terminal } from './Terminal.tsx'

/**
 * `model`: what the tile starts while the Model box is empty; '' is the vehicle's own. `swarm`: several can be started at once:
 * TP's are all but the helicopter (SITL.Layout.cs Swarms), and the two that TP hasn't are started one at a time as they were.
 */
interface Tile { /** what the choice of it is kept as (SITL_Vehicle), wherever it is in the list */ id: number; name: string; about: string; vehicle: SitlVehicle; model: string; swarm?: true; picture: ReactNode }
const arms = [[46.1, 17.9], [46.1, 46.1], [17.9, 46.1], [17.9, 17.9]] as const
const plane = <path d="M32 8c2 0 3 3 3 6v8l20 11v5l-20-6v10l6 5v4l-9-3-9 3v-4l6-5V32L9 38v-5l20-11v-8c0-3 1-6 3-6z" />
const tiles: readonly Tile[] = [
  { id: 1, name: 'Plane', about: 'Fixed wing', vehicle: 'plane', model: '', swarm: true, picture: plane },
  { id: 0, name: 'Multirotor', about: 'Quad, hexa, octa', vehicle: 'copter', model: '', swarm: true, picture: <>{arms.map(([x, y]) => <g key={`${x}${y}`} fill="none" stroke="currentColor" strokeWidth="3"><line className="dim" x1="32" y1="32" x2={x} y2={y} /><circle cx={x} cy={y} r="8" /></g>)}<rect x="27" y="27" width="10" height="10" rx="2" /></> },
  { id: 2, name: 'Rover', about: 'Car', vehicle: 'rover', model: '', swarm: true, picture: <><rect x="18" y="14" width="28" height="36" rx="6" />{[[10, 16], [48, 16], [10, 36], [48, 36]].map(([x, y]) => <rect key={`${x}${y}`} className="dim" fill="currentColor" x={x} y={y} width="6" height="12" rx="2" />)}</> },
  { id: 3, name: 'Helicopter', about: 'Traditional', vehicle: 'copter', model: 'heli', picture: <><rect x="4" y="18" width="52" height="3" rx="1.5" className="dim" fill="currentColor" /><rect x="28" y="20" width="3" height="8" /><ellipse cx="29" cy="35" rx="15" ry="9" /><path d="M42 32l17-1v4l-17 3z" /><rect x="57" y="25" width="3" height="14" rx="1.5" /></> },
  { id: 4, name: 'QuadPlane', about: 'Vertical take-off', vehicle: 'plane', model: 'quadplane', picture: quadPlanePicture },
  { id: 5, name: 'Sub', about: 'Underwater', vehicle: 'sub', model: '', picture: subPicture },
]

/** The map opens on the place there is, and the screen has it from here. */
function Opens({ at, map: to }: { at: LngLat; map: RefObject<GlMap | undefined> }) {
  const map = useMap()
  useEffect(() => {
    map.jumpTo({ center: [at.lng, at.lat], zoom: 16 })
    to.current = map
    return () => { to.current = undefined }
  }, [map])
  return null
}

/** the list of places is as wide as its line has room */
const GROWS = { flex: '1 1 0', minWidth: 0 } as const
/** TP GCSViews/SITL.cs, its SIMULATION screen. */
export default function Sitl() {
  const [saved, setSaved] = useSetting('sitl_saved_locations', '')
  const [last, setLast] = useSetting('sitl_last_location', firstPlace.Name)
  const own = parsePlaces(saved), places = allPlaces(own)
  // where it starts, and with the heading of: the place chosen last
  const named = places.find((p) => p.Name === last) ?? firstPlace
  const home = useSitlHome((s) => s.home) ?? { lat: named.Lat, lng: named.Lng }
  // the place home is at, which the list shows; none once home is somewhere else
  const chosen = placeAt(places, home, last)
  const setHome = (to: { lat: number; lng: number }) => useSitlHome.setState({ home: to })
  const map = useRef<GlMap>(undefined), alt = useGround()(home), units = useUnits()
  const [heading, setHeading] = useState(named.Heading)
  const [version, setVersion] = useSetting('sitl_download_version', STABLE)
  const [model, setModel] = useState('')
  const [speedup, setSpeedup] = useState(1), [fast, setFast] = useSetting('SITL_FastInitialize', true)
  const [wipe, setWipe] = useState(false)
  const [extra, setExtra] = useState('')
  const [logging, setLogging] = useSetting('SITL_Logging', true)
  const [speed, setSpeed] = useSetting('SITL_WindSpeed', 0), [direction, setDirection] = useSetting('SITL_WindDirection', 0), [turbulence, setTurbulence] = useSetting('SITL_WindTurbulence', 0)
  // the first, the plane, until another is picked
  const [vehicle, setVehicle] = useSetting('SITL_Vehicle', tiles[0]!.id)
  const tile = tiles.find((t) => t.id === vehicle) ?? tiles[0]!
  // TP's swarm is a count over 1, which starts at 1 each time (SITL.Layout.cs SwarmCard). By the maintainer a tick has it on, off
  // until it is ticked and kept as the camera's and the radio's are, and it is of two at least
  const [several, setSeveral] = useSetting('SITL_Swarm', false)
  const [count, setCount] = useState(10), [spacing, setSpacing] = useSetting('SITL_SwarmSpacing', 10)
  const [oneLink, setOneLink] = useSetting('SITL_SwarmOneLink', true)
  // whether Start starts a swarm, and all of it on one link, which a rover's can't be: TP Swarm, OneLink
  const swarm = tile.swarm === true && several, one = oneLink && tile.vehicle !== 'rover'
  const [picked, setPicked] = useState({ run: 0, vehicle: 0 })
  const [models, setModels] = useState<string[]>([])
  const { status, printed, starting } = useSitl()
  useEffect(() => void services.call('sitl.options', {}).then((o) => setModels(o.models.filter(Boolean)), () => undefined), [])

  const release = (releases[version] ?? releases[STABLE])[0]
  const at = { ...home, heading }, wind = { speed, direction, turbulence }
  const goTo = (p: { lat: number; lng: number }, level = false) => {
    // before anything of the screen changes: the view that goes is as it was
    if (map.current) swipeTo(map.current, p, 16, level)
    setHome({ lat: p.lat, lng: p.lng })
  }
  const choose = (name: string, list = places) => {
    const p = list.find((x) => x.Name === name) ?? firstPlace
    setLast(p.Name)
    setHeading(p.Heading)
    goTo({ lat: p.Lat, lng: p.Lng }, true)
  }
  const startSwarmOf = (of: SitlVehicle, link: boolean) => void startSwarm(`Swarm of ${count}`, { vehicle: of, count, spacing, oneLink: link, home: at, release, wind, logging, camera: cameraAtStart(true) })
  useShortcut('Ctrl+S', 'Start a swarm of simulated vehicles, each following the one before', () => startSwarmOf('copter', true))
  useShortcut('Ctrl+D', 'Start a swarm of separate simulated copters', () => startSwarmOf('copter', false))

  const find = async () => {
    const place = await askPlace()
    if (place) goTo(place)
  }
  const add = async () => {
    const name = (await prompt({ title: 'Save Location', label: 'Enter a name for this location:', action: 'Save', check: checkName }))?.trim()
    if (!name) return
    const list = addPlace(parsePlaces(saved), { Name: name, Lat: home.lat, Lng: home.lng, Heading: heading })
    setSaved(JSON.stringify(list))
    setLast(name)
  }
  const remove = async () => {
    if (!chosen || !(await confirm({ title: 'Remove Location', text: `Remove location '${chosen.Name}'?`, action: 'Remove', danger: true }))) return
    setSaved(JSON.stringify(parsePlaces(saved).filter((p) => p.Name !== chosen.Name)))
    choose(firstPlace.Name)
  }
  // from a start to Stop what they print is in the map's place, and the rest is off: TP SITL.Layout.cs ShowRunning. The first
  // vehicle's until another is picked
  const text = printed.find((p) => picked.run === status.run && p.vehicle === picked.vehicle) ?? printed[0]
  const nameOf = (n: number) => (n === 0 ? 'Simulator output' : `Vehicle ${n}`)
  const pick = (vehicle: number) => setPicked({ run: status.run, vehicle })
  // the camera is that vehicle's too
  const seen = status.instances?.find((i) => text && (text.vehicle === 0 || i.sysid === text.vehicle))
  // from Start until Stop, whether or not what was started still runs; and whether that is a swarm, whose vehicles have numbers
  // (TP RunningSwarm)
  const active = starting !== undefined || status.running || text !== undefined
  const ofSwarm = starting ? starting.swarm : printed.some((p) => p.vehicle > 0)
  // Start runs the vehicle picked, as a swarm where the Swarm card is on; Stop stops whatever runs, and a start that is under way.
  // TP SITL.Layout.cs StartOrStop
  const go = () => {
    if (active) void stopSitl()
    else if (swarm) startSwarmOf(tile.vehicle, one)
    else void startVehicle(tile.name, { vehicle: tile.vehicle, model: model.trim() || tile.model, home: at, speedup, fast, wipe, extra, release, wind, logging, camera: cameraAtStart(), radio: radioAtStart() })
  }
  const goes = active ? (ofSwarm ? 'Stop Swarm' : 'Stop') : swarm ? 'Start Swarm' : 'Start'
  // each has an id of its own: a touch meant for Start doesn't stop
  useTouchBarButtons([{ id: active ? 'stop' : 'start', label: goes, tone: active ? 'danger' : 'go', run: go }])

  return (
    <div className="body sitl">
      {text && (
        <div className="pn sitl-printed">
          {printed.length > 1 && <Tabs label="Simulators" tabs={printed.map((p) => ({ id: String(p.vehicle), label: nameOf(p.vehicle) }))} value={String(text.vehicle)} onChange={(id) => pick(Number(id))} />}
          <Terminal key={`${status.run} ${text.vehicle}`} printed={text} label={nameOf(text.vehicle)} />
        </div>
      )}
      <div className="pn rel" style={{ display: text && 'none' }}>
        <MapView provider={useSetting('MapType', '')[0]} remember="sitl_map" label="Home location" tilt cloudless onClick={({ lat, lng }) => setHome({ lat, lng })}>
          <Opens at={home} map={map} />
          <MapMarker at={home} alt={alt} draggable onDrop={({ lat, lng }) => setHome({ lat, lng })}>
            <div className="sitl-home"><HeadingDial at={home} alt={alt} heading={heading} onChange={setHeading} /><HomeMark tip="Home. Click on the map, or drag this, to put it somewhere else" /></div>
          </MapMarker>
          <div className="over">
            <div className="sitl-view col g8"><TiltButton /><NorthButton /></div>
            <ZoomRail /><MapType />
            <div className="sitl-where col g6"><Scale /><WherePill at={home} height={alt === undefined ? undefined : `Ground ${unitText(units, 'alt', alt)}`} /></div>
          </div>
        </MapView>
      </div>
      <div className="pn side">
        {/* the speed and the camera of what runs, over the options, which are blurred from Start until Stop */}
        {!starting && seen && (
          <div className="sitl-now">
            <SpeedCard />
            <CameraCard key={`${status.run} ${seen.instance}`} instance={seen.instance} camera={seen.camera} alone={printed.length === 1}>
              {printed.length > 1 && <KeyValue name="Vehicle"><Select label="Vehicle" onCard width={168} value={text!.vehicle} onChange={pick} options={printed.map((p) => ({ value: p.vehicle, label: nameOf(p.vehicle) }))} /></KeyValue>}
            </CameraCard>
          </div>
        )}
        <div className={cx('cards', active && 'off')}><fieldset disabled={active}>
          {/* one at a time, kept for the next time: TP SITL.Layout.cs Pick */}
          <Tiles label="Vehicle" least={170} value={tile.id} onPick={(id: number) => { setVehicle(id); /* a model is one vehicle's */ setModel('') }} options={tiles.map((t) => ({
            value: t.id, title: t.name, text: t.about, label: t.name, art: <svg className="sitl-art" width="56" height="56" viewBox="0 0 64 64" fill="currentColor">{t.picture}</svg>,
          }))} />
          <Card title="Home Location">
            {/* by the maintainer on one line: the list of places has the room the rest leaves */}
            <div className="sitl-place">
              <span className="k">Location</span>
              <Select label="Location" onCard style={GROWS} value={chosen?.Name} placeholder="Choose..." onChange={(n) => choose(n)} options={places.map((p) => ({ value: p.Name, label: p.Name, ...(!builtInPlaces.includes(p) && { group: own.includes(p) ? 'Saved' : 'ArduPilot' }) }))} />
              <span className="k">Heading</span>
              <NumberField aria-label="Heading" onCard width={78} unit="°" min={0} max={360} value={heading} onChange={setHeading} />
            </div>
            <div className="fx g4">
              <Button size="small" className="grow" tip="Goes to a place or an address" onClick={() => void find()}>Find</Button>
              <Button size="small" className="grow" tip="Keeps home and its heading under a name you give" onClick={() => void add()}>Add</Button>
              <Button size="small" className="grow" disabled={!chosen || !own.includes(chosen)} onClick={() => void remove()}>Remove</Button>
            </div>
          </Card>
          <Card title="Options">
            <KeyValue name="Version"><Select label="Version" onCard width={168} value={releases[version] ? version : STABLE} onChange={setVersion} options={releases.map(([, label], value) => ({ value, label }))} /></KeyValue>
            <KeyValue name="Model"><Combobox label="Model" onCard width={168} value={model} onChange={setModel} options={[{ value: '', label: 'Default' }, ...models.map((m) => ({ value: m, label: m }))]} allow={(t) => /^[\w+.:-]*$/.test(t)} /></KeyValue>
            <KeyValue name="Speed"><NumberField aria-label="Simulation speed" onCard width={96} unit="x" min={1} max={100} value={speedup} onChange={setSpeedup} /></KeyValue>
            <KeyValue name="Fast initialize"><Checkbox label="Fast initialize" tip="10x speed until ready to arm" checked={fast} onChange={setFast} /></KeyValue>
            <KeyValue name="Wipe"><Checkbox label="Wipe" tip="Start with default parameters" checked={wipe} onChange={setWipe} /></KeyValue>
            <KeyValue name="Logging"><Button size="small" onClick={() => void clearStorage('sitl')}>Delete logs</Button><Checkbox label="Logging" tip="The vehicle writes DataFlash logs" checked={logging} onChange={setLogging} /></KeyValue>
            <KeyValue name="Wind speed"><NumberField aria-label="Wind speed" onCard width={96} unit="m/s" min={0} max={40} decimals={0} value={speed} onChange={setSpeed} /></KeyValue>
            <KeyValue name="Wind direction"><NumberField aria-label="Wind direction" data-tip="The direction it blows from" onCard width={96} unit="°" min={0} max={359} decimals={0} value={direction} onChange={setDirection} /></KeyValue>
            <KeyValue name="Turbulence"><NumberField aria-label="Turbulence" onCard width={96} unit="m/s" min={0} max={20} decimals={0} value={turbulence} onChange={setTurbulence} /></KeyValue>
            <KeyValue name="Extra command line"><Field aria-label="Extra command line" onCard width={200} value={extra} onChange={setExtra} placeholder="--defaults my.parm" /></KeyValue>
          </Card>
          <CameraOptionsCard />
          <RadioOptionsCard />
          {/* how many, how far apart and how they are linked, for Start to start the vehicle picked as a swarm: TP SITL.Layout.cs SwarmCard */}
          <OptionCard title="Swarm" label="Swarm on" on={swarm} onChange={setSeveral} disabled={!tile.swarm}>
            <KeyValue name="Count"><NumberField aria-label="Count" onCard width={96} min={2} max={100} decimals={0} value={count} onChange={setCount} /></KeyValue>
            <KeyValue name="Spacing"><NumberField aria-label="Spacing" data-tip="Between vehicles, along the heading" onCard width={96} unit="m" min={1} max={1000} decimals={0} value={spacing} onChange={setSpacing} /></KeyValue>
            <KeyValue name="Links">
              <Segmented look="accent" label="Links" value={one ? 'one' : 'each'} onChange={(v) => setOneLink(v === 'one')}
                options={[{ value: 'one', label: 'One link', disabled: tile.vehicle === 'rover' }, { value: 'each', label: 'Separate' }]} />
            </KeyValue>
          </OptionCard>
        </fieldset></div>
        {/* TP SITL.Layout.cs _go: the one way to start and to stop. Under the options, by the maintainer, where TP has it over them; how a start goes is over it */}
        <div className="sitl-start">
          {starting && (
            <Card role="status" aria-label="Starting the simulator">
              <div className="fx g12"><span style={{ fontWeight: 700 }}>{starting.what}</span><span className="t2 s12 el grow">{starting.text}</span></div>
              <ProgressBar value={starting.percent} label="Starting the simulator" />
            </Card>
          )}
          <Button size="large" variant={active ? 'danger' : 'go'} className="sitl-go" onClick={go}>{goes}</Button>
        </div>
      </div>
    </div>
  )
}
