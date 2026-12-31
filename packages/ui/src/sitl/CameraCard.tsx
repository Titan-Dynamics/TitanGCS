/** The camera in a simulated vehicle's nose: what it starts with, and the one of a vehicle that runs. The maintainer's ardupilot-sitl, sitl_gui.py. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { cameraDefaults, cameraModes, cameraRates, cameraUrl, isAnalog, type CameraAtStart, type CameraMode, type CameraOptions, type SitlCamera } from '@tgcs/core/api/services-camera.ts'
import { Button, Card, Field, KeyValue, NumberField, Segmented, Select, Slider, toClipboard } from '../components/index.ts'
import { readSetting, useSetting, writeSetting } from '../stores/index.ts'
import { CAMERA_PORT, cameraPort } from '../video/presets.ts'
import { setCamera, useDrawn, watchPreview } from './camera/index.ts'
import { OptionCard } from './OptionCard.tsx'

const KEYS = { on: 'SITL_Camera', mode: 'SITL_CameraMode', fps: 'SITL_CameraFps', noise: 'SITL_CameraNoise', rain: 'SITL_CameraRain', port: CAMERA_PORT } as const
const d = cameraDefaults
const keep = (changes: Partial<CameraAtStart>): void => { for (const [k, v] of Object.entries(changes)) writeSetting(KEYS[k as keyof typeof KEYS], v) }
/** What was chosen last, where it can be used: a settings file can have anything. */
const percent = (v: number, first: number) => (v >= 0 && v <= 100 ? v : first)
const usable = (s: { mode: string; fps: number; noise: number; rain: number; port: number }): CameraOptions => ({
  mode: cameraModes.find((m) => m === s.mode) ?? d.mode, fps: cameraRates.find((r) => r === s.fps) ?? d.fps,
  noise: percent(s.noise, d.noise), rain: percent(s.rain, d.rain), port: cameraPort(s.port),
})
/** One vehicle has it on until it is ticked off; a swarm's are off until each is started. */
export const cameraAtStart = (swarm = false): CameraAtStart => ({
  on: !swarm && readSetting(KEYS.on, true),
  ...usable({ mode: readSetting(KEYS.mode, d.mode as string), fps: readSetting(KEYS.fps, d.fps), noise: readSetting(KEYS.noise, d.noise), rain: readSetting(KEYS.rain, d.rain), port: readSetting(KEYS.port, d.port) }),
})


/** `onDrag`: the noise or the rain while its slider is dragged */
function Options({ value, onChange, onDrag, portLocked }: { value: CameraOptions; onChange(changes: Partial<CameraOptions>): void; onDrag?(changes: Partial<CameraOptions>): void; portLocked?: boolean }) {
  // while it is dragged: what the services tell back is a moment behind
  const [dragged, setDragged] = useState<Partial<CameraOptions>>({})
  const slider = (label: string, key: 'noise' | 'rain') => (
    <KeyValue name={label}>
      <div style={{ width: 204 }}><Slider label={label} min={0} max={100} value={dragged[key] ?? value[key]} onChange={(n) => { setDragged({ [key]: n }); onDrag?.({ [key]: n }) }} onCommit={(n) => { setDragged({}); onChange({ [key]: n }) }} /></div>
    </KeyValue>
  )
  return (
    <>
      <Segmented<CameraMode> look="accent" label="Camera mode" value={value.mode} options={cameraModes.map((m) => ({ value: m, label: m }))} onChange={(mode) => onChange({ mode })} />
      <KeyValue name="FPS"><Select label="FPS" onCard width={96} value={value.fps} onChange={(fps) => onChange({ fps })} options={cameraRates.map((r) => ({ value: r as number, label: String(r) }))} /></KeyValue>
      <KeyValue name="Port"><NumberField aria-label="Camera port" data-tip={portLocked ? 'Stop the camera to change it' : 'RTSP'} onCard width={96} min={1024} max={65535} decimals={0} disabled={portLocked} value={value.port} onChange={(port) => onChange({ port })} /></KeyValue>
      {isAnalog(value.mode) && slider('Analog noise', 'noise')}
      {slider('Rain', 'rain')}
    </>
  )
}

/** With the options of a start. */
export function CameraOptionsCard() {
  const [on, setOn] = useSetting(KEYS.on, true)
  const [mode] = useSetting(KEYS.mode, d.mode as string), [fps] = useSetting(KEYS.fps, d.fps), [noise] = useSetting(KEYS.noise, d.noise), [rain] = useSetting(KEYS.rain, d.rain), [port] = useSetting(KEYS.port, d.port)
  return (
    <OptionCard title="Camera" label="Camera on" tip="On the HUD once the vehicle runs. A swarm’s are off at first" on={on} onChange={setOn}>
      <Options value={usable({ mode, fps, noise, rain, port })} onChange={keep} />
    </OptionCard>
  )
}

/** Of a vehicle that runs. `alone`: what is changed is kept for the next start. */
export function CameraCard({ instance, camera, alone, children }: { instance: number; camera: SitlCamera; alone: boolean; children?: ReactNode }) {
  const [busy, setBusy] = useState(false)
  const drawn = useDrawn((s) => s[instance])
  const url = cameraUrl(camera.port)
  const change = (changes: Partial<CameraOptions>) => {
    if (alone) keep(changes)
    void setCamera(instance, changes)
  }
  const turn = async () => {
    setBusy(true)
    await setCamera(instance, { on: !camera.on })
    setBusy(false)
  }
  const text = !camera.on ? camera.error || 'Off'
    : !camera.live ? 'Waiting for the vehicle'
      : `${Math.round(drawn?.fps ?? 0)} FPS, ${camera.watching ? `${camera.watching} watching` : 'nobody watching'}${drawn?.online === false ? '. Offline: only the map already loaded' : (drawn?.loading ?? 0) > 60 ? '. Loading the map' : ''}`
  return (
    <Card aria-label="Camera">
      <div className="fx g12">
        <span className="ct" style={{ fontWeight: 700 }}>Camera</span><span className="t2 s12 el grow" role="status">{text}</span>
        <Button size="small" disabled={busy} variant={camera.on ? 'danger-text' : 'accent'} aria-label={camera.on ? 'Stop camera' : undefined} onClick={() => void turn()}>{camera.on ? 'Stop' : 'Start camera'}</Button>
      </div>
      {children}
      {camera.live && <Preview instance={instance} />}
      <Options value={camera} onChange={change} onDrag={(changes) => void setCamera(instance, changes)} portLocked={camera.on} />
      <KeyValue name="URL">
        <Field onCard width={220} aria-label="Camera URL" readOnly value={url} />
        <Button size="small" onClick={() => toClipboard(url, 'Copied')}>Copy</Button>
      </KeyValue>
    </Card>
  )
}

function Preview({ instance }: { instance: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => watchPreview(instance, ({ width, height, data }) => {
    const c = ref.current
    if (!c) return
    if (c.width !== width || c.height !== height) Object.assign(c, { width, height })
    c.getContext('2d', { alpha: false })?.putImageData(new ImageData(data, width, height), 0, 0)
  }), [instance])
  return <canvas ref={ref} className="sitl-preview" width={320} height={180} role="img" aria-label="Camera picture" />
}
