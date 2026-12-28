import './tracker-ui.css'
import { useRef, useState } from 'react'
import type { TrackerState } from '@tgcs/core/api/tracker.ts'
import { unitText } from '@tgcs/core/util/units.ts'
import { Button, Card, Checkbox, Dot, KeyValue, NumberField, Select, showError, Slider } from '../../../components/index.ts'
import { portName } from '../../../connection/format.ts'
import { useSerialPorts } from '../../../connection/ports.ts'
import { link, readSetting, useSetting, useUnits } from '../../../stores/index.ts'
import { useHostState } from '../../../stores/follow.ts'
import { serialBauds } from '../../../windows/outputs/parts.tsx'
import { SetupPage } from '../mandatory/parts.tsx'
import { type AxisFields, fields, trackerConfig, types } from './config.ts'

const title = 'Antenna Tracker'
/** Turns an antenna to the vehicle with servos on this computer. It goes on while another page is open. TP Antenna/TrackerUI.cs. */
export default function TrackerUi() {
  const state = useHostState<TrackerState | undefined>(() => link.call('tracker.state', {}), (take) => link.on('tracker', take), undefined)
  const { ports } = useSerialPorts(), units = useUnits()
  const [type, setType] = useSetting('Tracker_CMB_interface', 'Maestro')
  const [path, setPath] = useSetting('Tracker_CMB_serialport', '')
  const [baud, setBaud] = useSetting('Tracker_CMB_baudrate', 57600)
  const [busy, setBusy] = useState(false)
  const [looking, setLooking] = useState<{ pan: number; snr: number }>()
  const [, setPan] = useSetting<number>(...fields.pan.trim)
  const finding = useRef<AbortController>(undefined)
  const on = state?.running ?? false, maestro = type === 'Maestro', degree = type === 'DegreeTracker'
  const press = () => {
    setBusy(true)
    ;(on ? link.call('tracker.stop', {}) : link.call('tracker.start', { path, baud, config: trackerConfig(readSetting) })).catch((e: unknown) => showError(title, e)).finally(() => { setBusy(false) })
  }
  const find = async () => {
    if (state?.finding) return finding.current?.abort()
    const stop = finding.current = new AbortController()
    try {
      const { pan } = await link.call('tracker.find', {}, { signal: stop.signal, onProgress: setLooking })
      setPan(pan)
    } catch (e) {
      if (!stop.signal.aborted) void showError(title, e)
    } finally { setLooking(undefined) }
  }
  const trimmed = () => {
    const { pan, tilt } = trackerConfig(readSetting)
    if (on) void link.call('tracker.trim', { pan: pan.trim, tilt: tilt.trim })
  }
  const axis = { disabled: on, maestro, degree, onTrim: trimmed, trimOff: state?.finding ?? false }
  const v = state?.vehicle, out = state?.output, unit = degree ? '°' : ' µs', shown = (n: number) => (degree ? (n / 10).toFixed(1) : String(n))
  return (
    <SetupPage title={title} warning="Settings that are wrong for the servos can damage them. Start with a small pulse range, and watch them as you connect.">
      <Card title="Connection">
        <KeyValue name="Type"><Select label="Type" width={230} value={type} options={types.map(({ value, label }) => ({ value, label }))} onChange={setType} disabled={on} /></KeyValue>
        <KeyValue name="Serial port" hint={ports.length ? undefined : 'No serial port found'}>
          <Select label="Serial port" width={230} value={path || undefined} placeholder="Choose one" options={[...ports.map((p) => ({ value: p.path, label: portName(p) })), ...(path && !ports.some((p) => p.path === path) ? [{ value: path, label: `${path} (not there)` }] : [])]} onChange={setPath} disabled={on} />
        </KeyValue>
        <KeyValue name="Baud rate"><Select label="Baud rate" width={230} value={baud} options={serialBauds.map((b) => ({ value: b, label: String(b) }))} onChange={setBaud} disabled={on} /></KeyValue>
        <div className="fx g8">
          <Dot {...(state && state.tone !== 'off' && { tone: state.tone })} /><span className="grow s14" role="status">{state?.status ?? '…'}{looking && `: ${Math.round(looking.pan)}°, ${looking.snr.toFixed(1)} dB`}</span>
          <Button disabled={!on} onClick={() => void find()}>{state?.finding ? 'Cancel' : 'Find Trim Pan (Sik Radio)'}</Button>
          <Button variant={on ? 'default' : 'primary'} busy={busy} disabled={!on && !path} onClick={press}>{on ? 'Disconnect' : 'Connect'}</Button>
        </div>
      </Card>
      <div className="track">
        <Axis name="Pan" of={fields.pan} limit={180} {...axis} />
        <Axis name="Tilt" of={fields.tilt} limit={readSetting<number>(...fields.tilt.range) / 2} {...axis} />
      </div>
      <Card title="Now">
        <KeyValue name="The vehicle from here" value={v ? `${v.azimuth.toFixed(0)}° from north, ${v.elevation.toFixed(1)}° up, ${unitText(units, 'dist', v.distance, 0)} away` : 'Not known'} />
        <KeyValue name="Sent to the servos" value={out ? `Pan ${shown(out.pan)}${unit}, tilt ${shown(out.tilt)}${unit}` : '–'} />
      </Card>
    </SetupPage>
  )
}
function Axis({ name, of, limit, disabled, maestro, degree, onTrim, trimOff }: { name: string; of: AxisFields; limit: number; disabled: boolean; maestro: boolean; degree: boolean; onTrim(): void; trimOff: boolean }) {
  const [trim, setTrim] = useSetting<number>(...of.trim)
  const [reverse, setReverse] = useSetting<boolean>(...of.reverse)
  const label = (s: string) => `${name} ${s.toLowerCase()}`
  return (
    <Card title={name}>
      <KeyValue name="Trim"><Slider label={label('Trim')} min={-limit} max={limit} step={1} value={trim} disabled={trimOff || degree} onChange={(v) => { setTrim(v); onTrim() }} /><span className="n deg">{trim}°</span></KeyValue>
      <Num name="Range of movement" label={label('Range of movement')} of={of.range} unit="°" max={360} off={disabled || degree} />
      <KeyValue name="Reverse"><Checkbox aria-label={label('Reverse')} checked={reverse} onChange={setReverse} disabled={disabled || degree} /></KeyValue>
      <Num name="Pulse range" label={label('Pulse range')} of={of.pulses} unit="µs" max={2000} off={disabled || degree} />
      <Num name="Pulse at the center" label={label('Pulse at the center')} of={of.center} unit="µs" max={2500} off={disabled || degree} />
      <Num name="Speed" label={label('Speed')} of={of.speed} max={16383} off={disabled || !maestro} />
      <Num name="Acceleration" label={label('Acceleration')} of={of.acceleration} max={255} off={disabled || !maestro} />
    </Card>
  )
}
function Num({ name, label, of, unit, max, off }: { name: string; label: string; of: readonly [string, number]; unit?: string; max: number; off: boolean }) {
  const [value, set] = useSetting<number>(...of)
  return <KeyValue name={name}><NumberField aria-label={label} width={120} unit={unit} value={value} min={0} max={max} decimals={0} disabled={off} onChange={set} /></KeyValue>
}
