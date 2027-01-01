/** TP ConfigFlightModes.cs and its Layout. */
import { canBeSimple, CHANNELS, isReceived, modeChannel, modeChannelParam, modeParam, modeRanges, modeStarts, positionOf, switchPlace } from '@tgcs/core/setup/channels.ts'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import { Card, Checkbox, KeyValue, Table, Tr } from '../../../components/index.ts'
import { ParamControl, ParamSelect, useMeta, useParamValue } from '../../../params/index.ts'
import { useParams, useSelectedVehicle } from '../../../stores/index.ts'
import { useModes } from '../../../shell/modes.ts'
import { About, LinkTo, PulseBar, SetupPage, usePulses } from './parts.tsx'

export default function Modes() {
  const v = useSelectedVehicle()
  return v ? <For v={v} /> : null
}
function For({ v }: { v: VehicleInfo }) {
  const params = useParams(), meta = useMeta(), modes = useModes(v), pulses = usePulses('in', CHANNELS)
  const param = modeChannelParam(params), channel = modeChannel(params), pulse = channel > 0 ? pulses[channel - 1] : undefined, position = positionOf(pulse)
  const copter = v.firmware === 'ArduCopter2', simple = copter && params.has('SIMPLE')
  const listOf = (name: string) => {
    const now = params.get(name) && Math.round(params.get(name)!.value)
    // Initialising is only the mode a plane starts in
    const all = v.firmware === 'PX4' ? meta(name)?.values?.all.map((o) => ({ value: o.value, label: o.name })) ?? [] : modes.filter((m) => !(v.firmware === 'ArduPlane' && m.id === 16)).map((m) => ({ value: m.id, label: m.name }))
    // it can be set to one that isn't listed, such as a quadplane's on a plane that isn't one
    return now === undefined || all.some((m) => m.value === now) ? all : [...all, { value: now, label: meta(name)?.values?.all.find((o) => o.value === now)?.name ?? `Mode ${now}` }]
  }
  // both tables have them, one under the other
  const columns = `64px minmax(160px,1fr) minmax(150px,220px)${simple ? ' 80px 110px' : ''}`
  const heads = ['#', 'PWM', 'Mode', ...(simple ? ['Simple Mode', 'Super Simple Mode'] : [])]
  const channels = Array.from({ length: CHANNELS }, (_, i) => i + 1), aux = channels.filter((c) => c > 4 && params.has(`RC${c}_OPTION`)) // the first four are the sticks
  return (
    <SetupPage title="Flight Modes" width={simple ? 700 : 580}>
      {param && <div className="fx g12">
        <span className="t2">Mode channel</span>
        <ParamSelect name={param} label="Mode channel" width={130} options={[{ value: 0, label: 'Disabled' }, ...channels.map((c) => ({ value: c, label: `Channel ${c}` }))]} />
        {channel > 0 && <><PulseBar value={pulse ?? 0} label="Mode channel now" /><span className="n">{isReceived(pulse) ? pulse : 'No signal'}</span></>}
      </div>}
      {modeParam(params, 1) === undefined ? <About>This vehicle has no mode switch.</About> : <Table label="Flight modes" columns={columns} least={simple ? 640 : 420} heads={heads}>
        {modeRanges.map((range, i) => {
          const name = modeParam(params, i + 1)
          if (!name) return null
          const list = listOf(name), mode = list.find((m) => m.value === Math.round(params.get(name)!.value))?.label ?? ''
          return <Tr key={range} now={i === position} label={`Flight Mode ${i + 1}`} cells={[i + 1, <><Span from={modeStarts[i]!} to={modeStarts[i + 1]} now={i === position ? pulse : undefined} /><span style={{ width: 92 }}>{range}</span></>, <ParamSelect key="m" name={name} label={`Flight Mode ${i + 1}`} width="100%" options={list} />, ...(simple ? [<Bit key="s" name="SIMPLE" bit={i} label={`Simple Mode ${i + 1}`} disabled={!canBeSimple(mode)} />, params.has('SUPER_SIMPLE') && <Bit key="u" name="SUPER_SIMPLE" bit={i} label={`Super Simple Mode ${i + 1}`} disabled={!canBeSimple(mode)} />] : [])]} />
        })}
      </Table>}
      {simple && <Card><KeyValue name="Simple and Super Simple description"><LinkTo href="https://ardupilot.org/copter/docs/simpleandsuper-simple-modes.html">Read more</LinkTo></KeyValue></Card>}
      {aux.length > 0 && <h3 className="h2" style={{ marginTop: 12 }}>Aux Functions</h3>}
      {aux.length > 0 && <Table label="Aux Functions" columns={columns} least={simple ? 640 : 420} heads={['Channel', 'Position', 'Function']}>
        {aux.map((c) => {
          const o = `RC${c}_OPTION`, now = pulses[c - 1]
          return <Tr key={o} label={o} off={params.get(o)!.value === 0} cells={[<span key="c" className="fx aux-ch">{c}{c === channel && <small className="cy">Mode</small>}</span>,
            <><PulseBar value={now ?? 0} label={`Channel ${c} now`} /><span style={{ width: 92 }} data-tip="A switch is low under 1200, high over 1800 and in the middle between them">{isReceived(now) ? `${now} ${switchPlace(params, c, now)}` : 'No signal'}</span></>, <ParamControl key="f" name={o} label={`Function of ${o}`} width="100%" />]} />
        })}
      </Table>}
    </SetupPage>
  )
}
/** A position's part of the pulses, as long as PulseBar's, and where the switch is in it now. */
function Span({ from, to = 2200, now }: { from: number; to?: number | undefined; now: number | undefined }) {
  const at = (v: number) => Math.max(0, Math.min(100, (v - 800) / 14))
  return <span className="pb" aria-hidden><i style={{ left: `${at(from)}%`, width: `${at(to) - at(from)}%` }} />{now !== undefined && <b style={{ left: `${at(now)}%` }} />}</span>
}
/** SIMPLE and SUPER_SIMPLE hold a bit for each position. */
function Bit({ name, bit, label, disabled }: { name: string; bit: number; label: string; disabled: boolean }) {
  const p = useParamValue(name), value = Math.round(p.value ?? 0)
  return <Checkbox label={label} checked={((value >> bit) & 1) === 1} disabled={disabled} onChange={() => void p.set(value ^ (1 << bit))} />
}
