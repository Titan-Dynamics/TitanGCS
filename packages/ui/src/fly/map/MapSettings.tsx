import { TfrStatus } from '../../map/airspace/Airspace.tsx'
import { ADSB_MOST, ADSB_MOST_DEFAULT, ADSB_MODELS } from '../../map/airspace/traffic.ts'
import { showWindow } from '../../windows/WindowHost.tsx'
import { Button, Checkbox, ColorField, Dialog, NumberField, prompt, Select, showError } from '../../components/index.ts'
import { lineColors } from '../../map/index.ts'
import { LENGTH, LINES } from '../../map/ModelLayer.tsx'
import { ProviderPicker } from '../../map/ProviderPicker.tsx'
import { desktop, readSetting, useSetting, useSettingsFrom, writeSetting } from '../../stores/index.ts'
import { HEIGHTS } from '../../map/wind.ts'
import { WIND_HEIGHT } from '../../map/use-wind.ts'
import { TRACKPAD } from '../../map/camera.ts'
import { HAZE, HAZE_DEFAULT } from '../../map/sky.ts'
import { COLOR, COLOR2, defaults as in3D, hasOwnColors, keys as keys3D, toArgb, useMap3D } from '../../map3d/settings.ts'
import { COORD_SYSTEMS, coordSystem } from './coords.ts'
import { css } from '../../theme/tokens.ts'

/**
 * Each line with the setting that draws it. TP's window has Direction to WP and Target Heading the other way round: there,
 * unticking one hides the other's line (GMapMarkerPlane.cs draws DisplayNavBearing green and DisplayTarget orange).
 */
/** the setting that draws the way the vehicle came: on until turned off */
/** the unit of the wind's dial, by its key in a dashboard's; the planner's while it is empty */
export const WIND_UNIT = 'Map2D_WindUnit'
export const TRACK = 'Map_ShowTrack'
const lines = [
  ['Flight Path', TRACK, 'map.track'], ['Current Heading', 'GMapMarkerBase_DisplayHeading', lineColors.heading], ['Direction to WP', 'GMapMarkerBase_DisplayTarget', lineColors.target],
  ['Target Heading', 'GMapMarkerBase_DisplayNavBearing', lineColors.bearing], ['Ground Track', 'GMapMarkerBase_DisplayCOG', lineColors.course],
  ['Turn Radius', 'GMapMarkerBase_DisplayRadius', lineColors.radius],
] as const
const tooltipDefault = '{alt}{altunit} {airspeed}{speedunit} id:{sysid} Sats:{satcount} HDOP:{gpshdop} Volts:{battery_voltage}'
const keys = [
  ...lines.map(([, key]) => key), LENGTH, 'GMapMarkerBase_InactiveStyle', 'mapicondesc', 'Map2D_ClickWaypointGoThere',
  'Map2D_ShowWind', WIND_UNIT, 'Map2D_ShowMissionProgress', 'Map2D_ShowPosition', 'Map2D_CoordinateSystem', 'NUM_tracklength', 'mapCache',
  'Map_Weather', 'Weather_Wind', WIND_HEIGHT, 'Weather_Clouds', 'Weather_Rain', 'showairports', 'ShowNoFly', 'showtfr', 'enableadsb', ADSB_MODELS,
  keys3D.fov, keys3D.clouds, HAZE, keys3D.scale, keys3D.stlPath, keys3D.smooth, COLOR, COLOR2, TRACKPAD,
]
/**
 * TP Map3DSettingsDialog.cs: what the map takes of the 3D map's settings, under TP's keys. Not its Camera Dist and Camera
 * Height, by the maintainer: the chase camera starts behind the vehicle by the model's size, and is moved by dragging and the wheel.
 */
const amounts = [
  ['Camera FoV', keys3D.fov, in3D.fov, { min: 30, max: 120, step: 5, decimals: 0, unit: '°' }],
  ['Cloud Density', keys3D.clouds, in3D.clouds, { min: 0, max: 100, step: 10, decimals: 0, unit: '%' }],
  ['Haze', HAZE, HAZE_DEFAULT, { min: 0, max: 100, step: 10, decimals: 0, unit: '%' }],
] as const

/**
 * The one map's settings: TP's Map2DSettingsDialog.cs and what the tilted map takes of its Map3DSettingsDialog.cs.
 * A change shows at once, where TP applies them as the window closes; Reset puts back the defaults.
 */
export function MapSettings({ onClose }: { onClose(): void }) {
  const [length, setLength] = useSetting(LENGTH, LINES)
  const [others, setOthers] = useSetting('GMapMarkerBase_InactiveStyle', 'Transparent')
  const [tip, setTip] = useSetting('mapicondesc', '')
  const [system, setSystem] = useSetting('Map2D_CoordinateSystem', 'GEO')
  const [track, setTrack] = useSetting('NUM_tracklength', 200)
  const [access, setAccess] = useSetting('mapCache', 'ServerAndCache')
  const [weather] = useSetting('Map_Weather', false), [wind] = useSetting('Weather_Wind', true), [windHeight, setWindHeight] = useSetting(WIND_HEIGHT, 'Auto')
  const [traffic, setTraffic] = useSetting('enableadsb', false)
  const [most, setMost] = useSetting(ADSB_MOST, ADSB_MOST_DEFAULT)
  const saved = useSettingsFrom('mapicondesc_default')['mapicondesc_default'] ?? tooltipDefault
  const tooltip = async (on: boolean) => {
    if (!on) return setTip('')
    const text = await prompt({ title: 'Tooltip', label: 'What do you want it to show?', value: saved, action: 'Show' })
    if (!text) return
    setTip(text)
    writeSetting('mapicondesc_default', text)
  }
  return (
    <Dialog title="Map Settings" width={640} onClose={onClose}
      footer={<><Button variant="primary" onClick={onClose}>Close</Button><Button onClick={() => { for (const k of keys) writeSetting(k, null) }}>Reset</Button></>}>
      {/* one under the other where two have no room, as on a phone */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 270px), 1fr))', gap: 20, alignItems: 'start' }}>
        <div className="col g16">
          <Group title="Legend">
            {lines.map(([label, key, color]) => (
              <div key={key} className="fx g8">
                <svg width="30" height="16" aria-hidden><rect width="30" height="16" rx="4" style={{ fill: css('map.vehicle.swatch') }} /><path d="M6 8H24" style={{ stroke: css(color) }} strokeWidth="3" strokeLinecap="round" /></svg>
                <Toggle label={label} setting={key} />
              </div>
            ))}
            <Line label="Line Length"><NumberField value={length} onChange={setLength} min={0} max={2000} step={10} width={110} unit="px" aria-label="Line Length" /></Line>
          </Group>
          <Group title="Vehicle">
            {amounts.map(([label, key, first, o]) => <Amount key={key} label={label} setting={key} first={first} {...o} />)}
            <Line label="Model File"><ModelFile /></Line>
            <Amount label="Model Scale" setting={keys3D.scale} first={in3D.scale} min={0.1} max={10} step={0.1} decimals={2} unit="m" />
            <ModelColors />
            <Line label="Other Vehicles"><Select label="Other Vehicles" value={others === 'Normal' ? others : 'Transparent'} onChange={setOthers} width={150} options={['Normal', 'Transparent'].map((v) => ({ value: v, label: v }))} /></Line>
            <Checkbox checked={tip !== ''} onChange={(on) => void tooltip(on)}>Show a tooltip on the vehicle</Checkbox>
            <Toggle label="Smooth movement" setting={keys3D.smooth} />
            <Toggle label="Trackpad controls" setting={TRACKPAD} />
          </Group>
        </div>
        <div className="col g16">
          <Group title="Map">
            <Line label="Type"><ProviderPicker /></Line>
            <Line label="Track Length"><NumberField value={track} onChange={setTrack} min={100} max={200000} step={100} width={110} aria-label="Track Length" /></Line>
            <Line label="Map Access"><Select label="Map Access" value={access} onChange={setAccess} width={150} options={['ServerAndCache', 'ServerOnly', 'CacheOnly'].map((v) => ({ value: v, label: v }))} /></Line>
            <div className="fx g8">
              <Button className="grow" onClick={() => void openCache()}>Cache Folder</Button>
              <Button className="grow" onClick={() => { onClose(); showWindow('offline-maps') }}>Offline Maps</Button>
              <Button className="grow" onClick={() => { onClose(); showWindow('propagation') }}>Propagation</Button>
            </div>
          </Group>
          <Group title="Overlays">
            <Toggle label="Weather" setting="Map_Weather" off />
            {weather && <div className="fx g12" style={{ flexWrap: 'wrap' }}>
              <Toggle label="Wind" setting="Weather_Wind" />
              <Toggle label="Cloud cover" setting="Weather_Clouds" />
              <Toggle label="Rain" setting="Weather_Rain" />
            </div>}
            {weather && wind && <Line label="Wind Height"><Select label="Wind Height" value={windHeight} onChange={setWindHeight} width={150} options={['Auto', ...HEIGHTS.map((h) => String(h.height))].map((v) => ({ value: v, label: v === 'Auto' ? v : `${v} m` }))} /></Line>}
            <p className="s12 t3">Sends map locations to Open-Meteo and RainViewer (both non-commercial use only) and NASA or EUMETSAT. Clouds are from satellites, up to an hour old, and rain from radars, up to 45 minutes old, or a forecast where there are none. Lightning is not measured. Wind is NOAA's forecast: on Auto it is higher the further out the map is.</p>
            <Toggle label="Airports" setting="showairports" />
            <Toggle label="No-fly zones" setting="ShowNoFly" />
            <div className="fx g12" style={{ alignItems: 'center' }}>
              <Checkbox checked={traffic} onChange={(on) => void (on ? askTraffic() : Promise.resolve(true)).then((yes) => yes && setTraffic(on))}>ADS-B traffic</Checkbox>
              {/* how many at most, the nearest to the vehicle or to the middle of the map (by the maintainer) */}
              {traffic && <NumberField small aria-label="Most aircraft" start="Max" data-tip="Most aircraft shown, the nearest" value={most} min={1} max={2000} step={10} decimals={0} width={100} onChange={setMost} />}
            </div>
            {traffic && <Toggle label="Always show 3D models" setting={ADSB_MODELS} off />}
            <Toggle label="TFRs (US temporary flight restrictions)" setting="showtfr" />
            <TfrStatus />
          </Group>
          <Group title="On the Map">
            <Toggle label="Click on a waypoint to go there" setting="Map2D_ClickWaypointGoThere" />
            <p className="s12 t3">Makes it the current waypoint and switches to Auto, after asking.</p>
            <Toggle label="Wind compass" setting="Map2D_ShowWind" />
            <Toggle label="Mission progress" setting="Map2D_ShowMissionProgress" />
            <Toggle label="Position" setting="Map2D_ShowPosition" />
            <Line label="Coordinates"><Select label="Coordinates" value={coordSystem(system)} onChange={setSystem} width={110} options={COORD_SYSTEMS.map((v) => ({ value: v, label: v }))} /></Line>
          </Group>
        </div>
      </div>
    </Dialog>
  )
}
async function openCache(): Promise<void> {
  try {
    const { dataDir } = await desktop.call('app.info', {})
    await desktop.call('shell.showItem', { path: `${dataDir}/tiles` })
  } catch (e) {
    await showError('The map cache folder couldn’t be opened', e)
  }
}
/** TP AskAdsbServer: the server, and a TCP one's port. False if canceled. */
async function askTraffic(): Promise<boolean> {
  const answer = await prompt({ title: 'ADS-B Server', label: 'Server IP or API base URL (see ardupilot.org/planner/docs/common-adsb.html). Live data from adsb.fi is for personal, non-commercial use.', value: readSetting('adsbserverv2', readSetting('adsbserver', '')) || 'https://opendata.adsb.fi', action: 'OK' })
  if (!answer) return false
  const server = answer.trim().replace(/\/$/, '')
  if (!/^http/i.test(server)) {
    const port = await prompt({ title: 'Server port', label: 'Server port?', value: readSetting('adsbport', '30003'), action: 'OK' })
    if (!port) return false
    writeSetting('adsbport', port.trim())
  }
  writeSetting('adsbserverv2', server)
  return true
}
function Amount({ label, setting, first, ...o }: { label: string; setting: string; first: number; min: number; max: number; step: number; decimals: number; unit: string }) {
  const [value, set] = useSetting(setting, first)
  return <Line label={label}><NumberField value={value} onChange={set} {...o} width={110} steppers aria-label={label} /></Line>
}
/**
 * The vehicles' two colors, kept as .NET's Color.ToArgb writes them; the theme's until one is picked, and again when a theme is
 * chosen. A person's own GLB file has its own.
 */
function ModelColors() {
  const { primary, secondary, stlPath } = useMap3D(), off = hasOwnColors(stlPath)
  return ([['Primary Color', primary, COLOR], ['Secondary Color', secondary, COLOR2]] as const).map(([label, value, key]) => (
    <Line key={key} label={label}><ColorField aria-label={label} width={110} value={value} disabled={off} onChange={(c) => writeSetting(key, toArgb(c))} /></Line>
  ))
}
/** The person's own file in place of the model of the vehicle's type: an STL in the primary color, a GLB in its own */
function ModelFile() {
  const [path, set] = useSetting(keys3D.stlPath, '')
  const pick = async () => {
    const chosen = await desktop.call('file.choosePath', { title: 'Select Model File', filters: [{ name: '3D Models', extensions: ['glb', 'stl'] }], directory: false })
    if (chosen) set(chosen)
  }
  return (
    <>
      <Button size="small" onClick={() => void pick()}><span className="el" style={{ maxWidth: 110 }}>{path.split(/[\\/]/).pop() || 'Choose File…'}</span></Button>
      <Button size="small" disabled={!path} onClick={() => set(null)}>Default</Button>
    </>
  )
}
function Toggle({ label, setting, off = false }: { label: string; setting: string; off?: boolean }) {
  const [on, set] = useSetting(setting, !off)
  return <Checkbox checked={on} onChange={set}>{label}</Checkbox>
}
const Group = ({ title, children }: { title: string; children: React.ReactNode }) => <section className="col g8"><h3 className="h3">{title}</h3>{children}</section>
const Line = ({ label, children }: { label: string; children: React.ReactNode }) => <div className="fx g10"><span className="grow">{label}</span>{children}</div>
