/** How a vehicle's rate controllers follow what they are asked for, in a log of a flight. ArduPilot's PID Review. */
import { useMemo, useState } from 'react'
import { PID_KEYS, type LogSeriesItem, type PidAxis, type PidKey, type PidResult, type StepStats } from '@tgcs/core/api/services-logs.ts'
import { PID_PARAMS } from '@tgcs/core/logs/pid.ts'
import { significant } from '@tgcs/core/util/number.ts'
import { Card, Checkbox, Select, Table, Tr } from '../../components/index.ts'
import { PlotKey, PlotLegend, plotColor, TimePlot, type Range } from '../../plots/index.ts'
import { services } from '../../stores/index.ts'
import { paramText, sinceText } from '../model.ts'
import { useAsked } from '../use-log.ts'
import { frequencyAxis, UnitFields, type Look } from './Response.tsx'
import { inMs, Overview, ReviewShell, useLines, useReview, useWorked, SINCE, YROOM } from './shared.tsx'
import { Waterfall } from './Waterfall.tsx'

const SIZES = [6, 7, 8, 9, 10, 11, 12].map((n) => 2 ** n)
const NAMES: Record<PidKey, string> = { Tar: 'Target', Act: 'Actual', Err: 'Error', P: 'P', I: 'I', D: 'D', FF: 'FF', DFF: 'D FF', Out: 'Output' }
const INPUTS: readonly PidKey[] = ['Tar', 'Act', 'Err']
const colorOf = (key: PidKey) => plotColor(key === 'Out' ? 0 : INPUTS.includes(key) ? INPUTS.indexOf(key) : PID_KEYS.indexOf(key) - 2)
const HINT = 'Open a log of a flight with PID or RATE messages'
type Scale = 'db' | 'linear' | 'power'
const SCALES = [{ value: 'db', label: 'dB' }, { value: 'linear', label: 'Linear' }, { value: 'power', label: 'dB/Hz' }] as const
const none: readonly number[] = []

export default function PidReview() {
  const review = useReview(), { info } = review
  const sources = useAsked<{ id: string; type: string; name: string }[] | undefined>(info?.id, true, (id) => services.call('logs.pidSources', { id }), undefined)
  const [chosen, setChosen] = useState('')
  const source = sources?.find((s) => s.id === chosen) ?? sources?.[0]
  const part = info && source ? `${info.id} ${source.id}` : undefined
  const { value: axis, busy } = useWorked(part, '', (o) => services.call('logs.pidAxis', { id: info!.id, axis: source!.id }, o))
  const [asked, setSize] = useState<number>()
  const [look, setLook] = useState<Pick<Look, 'log' | 'rpm'>>({ log: false, rpm: false })
  const [scale, setScale] = useState<Scale>('db')
  const longest = Math.max(0, ...(axis?.sets ?? []).map((s) => s.longest ?? 0))
  // the usual size, and a smaller one where no more samples came in a row
  const size = asked ?? (SIZES.filter((n) => n <= Math.min(512, longest)).at(-1) || 512)
  return (
    <ReviewShell review={review} hint={HINT} busy={busy} missing={sources?.length === 0 ? 'The log has no PID or RATE messages with the parameters of their controllers.' : undefined} tools={<>
      <Select small label="Axis" width={150} disabled={!sources?.length} placeholder="Axis" value={source?.id} onChange={setChosen} options={(sources ?? []).map((s) => ({ value: s.id, label: s.name, hint: s.type }))} />
      <label className="fx g6 s12" data-tip="How many are worked out at a time. More tell close frequencies apart, and fewer even out the noise.">Samples
        <Select small label="Samples" width={86} value={size} onChange={setSize} options={SIZES.map((v) => ({ value: v, label: String(v), disabled: v > longest }))} /></label>
      <label className="fx g6 s12">Magnitude<Select small label="Magnitude" width={92} value={scale} onChange={setScale} options={SCALES} /></label>
      <UnitFields look={look} onChange={setLook} />
    </>}>
      {info && axis && <Axis key={part} id={info.id} axis={axis} size={size} scale={scale} look={look} info={info} />}
    </ReviewShell>
  )
}
function Axis({ id, info, axis, size, scale, look }: { id: string; info: Parameters<typeof Overview>[0]['info']; axis: PidAxis; size: number; scale: Scale; look: Pick<Look, 'log' | 'rpm'> }) {
  const all = useMemo((): Range => [axis.from / 1000, axis.to / 1000], [axis])
  const [view, setView] = useState<Range>()
  const [hidden, setHidden] = useState<readonly PidKey[]>(['Err'])
  const [off, setOff] = useState(none)
  const [drawn, setDrawn] = useState<PidKey>('Out')
  const { value: result, busy, error } = useWorked(`${id} ${axis.id} ${size}`, JSON.stringify(view), (o) => services.call('logs.pid', { id, axis: axis.id, size, ...inMs(view) }, o))
  const { value: picture } = useWorked(`${id} ${axis.id} ${size} ${drawn}`, '', (o) => services.call('logs.pidSpectrogram', { id, axis: axis.id, key: drawn, size }, o))
  const toggle = (key: PidKey) => setHidden((h) => (h.includes(key) ? h.filter((k) => k !== key) : [...h, key]))
  const same = { all, view, onView: setView, sync: axis.id }
  const on = axis.sets.map((_, i) => i).filter((i) => !off.includes(i) && result?.sets[i])
  return (
    <>
      <Overview info={info} all={all} view={view} onView={setView} />
      <div className="lt-page grow">
        <Signals name="Inputs" info={info} axis={axis} keys={axis.keys.filter((k) => INPUTS.includes(k))} hidden={hidden} onToggle={toggle} {...same} />
        <Spectrum axis={axis} result={result} on={on} scale={scale} look={look} text={error ?? (busy === undefined ? 'Too few samples in a row' : '')} />
        <Signals name="Outputs" info={info} axis={axis} keys={axis.keys.filter((k) => !INPUTS.includes(k))} hidden={hidden} onToggle={toggle} {...same} />
        <Step axis={axis} result={result} on={on} />
        <section className="col g4 la-graph lt-wide" aria-label="Spectrogram">
          <div className="fx g8"><span className="b s12 grow">Spectrogram</span><Select small label="Signal" width={110} value={drawn} onChange={setDrawn} options={axis.keys.map((k) => ({ value: k, label: NAMES[k] }))} /></div>
          <Waterfall label="Spectrogram" r={picture} {...same} />
        </section>
        <Sets axis={axis} size={size} off={off} onOff={setOff} />
      </div>
    </>
  )
}

const DEG = 180 / Math.PI
/** What draws one of them: what was asked for and came are in the unit of the axis, as the spectra are. */
function itemOf(axis: PidAxis, key: PidKey): LogSeriesItem {
  if (axis.type === 'RATE') return { type: 'RATE', field: { Tar: `${axis.id.at(-1)}Des`, Act: axis.id.at(-1)!, Out: `${axis.id.at(-1)}Out` }[key as 'Tar' | 'Act' | 'Out'] }
  if (key === 'Out') return { expression: axis.keys.filter((k) => k !== 'Out' && !INPUTS.includes(k)).map((k) => `${axis.type}.${k}`).join('+') }
  return { type: axis.type, field: key, ...(INPUTS.includes(key) && axis.radians && { modifier: `x${DEG}` }) }
}
function Signals({ name, info, axis, keys, hidden, onToggle, view, ...plot }: {
  name: string; info: Parameters<typeof Overview>[0]['info']; axis: PidAxis; keys: readonly PidKey[]; hidden: readonly PidKey[]; onToggle: (key: PidKey) => void; all: Range; view: Range | undefined; onView: (v: Range | undefined) => void; sync: string
}) {
  const data = useLines(info, useMemo(() => keys.map((k) => itemOf(axis, k)), [axis, keys]), view), unit = name === 'Inputs' ? axis.unit : undefined
  const items = keys.map((k) => ({ label: NAMES[k], color: colorOf(k), hidden: hidden.includes(k) }))
  return (
    <section className="col g4 la-graph" aria-label={name}>
      <div className="fx g10"><span className="b s12">{name}</span>{unit && <span className="t3 s12">{unit}</span>}<PlotLegend items={items} onToggle={(i) => onToggle(keys[i]!)} /></div>
      <TimePlot {...plot} view={view} label={name} series={data.length > items.length ? items.map((i) => ({ ...i, width: 1.5 })) : []} data={data} {...SINCE} yRoom={YROOM} yText={(y) => String(significant(y, 3))} />
    </section>
  )
}

function Spectrum({ axis, result, on, scale, look, text }: { axis: PidAxis; result: PidResult | undefined; on: readonly number[]; scale: Scale; look: Pick<Look, 'log' | 'rpm'>; text: string }) {
  const [hidden, setHidden] = useState<readonly PidKey[]>(() => axis.keys.filter((k) => k !== 'Tar' && k !== 'Act' && k !== 'Out'))
  const [signal, setSignal] = useState<PidKey>('Act')
  const many = on.length > 1, x = useMemo(() => frequencyAxis(look), [look])
  const lines = useMemo(() => (many ? on.map((set) => ({ set, key: signal, label: `Set ${set + 1}`, color: plotColor(set), hidden: false }))
    : axis.keys.map((key) => ({ set: on[0] ?? 0, key, label: NAMES[key], color: key === 'Out' ? '--t1' : plotColor(PID_KEYS.indexOf(key)), hidden: hidden.includes(key) }))), [many, on, signal, axis, hidden])
  const data = useMemo(() => {
    if (!result || !on.length) return undefined
    // what doesn't change at all has no place on a scale of logarithms
    const first = look.log ? 1 : 0, of = (v: number) => (scale === 'linear' ? v : v > 0 ? (scale === 'db' ? 20 : 10) * Math.log10(v) : null)
    return [Array.from(result.freq.subarray(first), x.x), ...lines.map((l) => Array.from(result.sets[l.set]?.[scale === 'power' ? 'power' : 'amplitude'][l.key]?.subarray(first) ?? [], of))]
  }, [result, on, lines, scale, look, x])
  return (
    <section className="col g4 la-graph" aria-label="Frequencies">
      <div className="fx g10">
        <span className="b s12">Frequencies</span>
        {many && <Select small label="Signal" width={110} value={signal} onChange={setSignal} options={axis.keys.map((k) => ({ value: k, label: NAMES[k] }))} />}
        <PlotLegend items={lines} {...(!many && { onToggle: (i) => setHidden((h) => (h.includes(axis.keys[i]!) ? h.filter((k) => k !== axis.keys[i]) : [...h, axis.keys[i]!])) })} />
      </div>
      {data ? <TimePlot label="Frequencies" data={data} series={lines.map((l) => ({ ...l, width: 1.5 }))} xText={x.text} xLabel={x.label} {...(x.ticks && { xTicks: x.ticks })} yRoom={YROOM} yText={(y) => String(significant(y, 3))} />
        : <div className="grow la-none rd s12">{text}</div>}
    </section>
  )
}

const ms = (s: number | undefined) => (s === undefined ? '–' : `${Math.round(s * 1000)} ms`)
const statsText = (s: StepStats | undefined): string | undefined => s && (s.peak === undefined ? `ends at ${s.final.toFixed(2)}` : `rise ${ms(s.rise)}, overshoot ${Math.round(s.overshoot!)}%, settles ${ms(s.settling)}, ends at ${s.final.toFixed(2)}`)
/** What the rate would do if a step was asked for, worked out of all that was. */
function Step({ axis, result, on }: { axis: PidAxis; result: PidResult | undefined; on: readonly number[] }) {
  const { data, series, items } = useMemo(() => {
    const steps = result ? on.flatMap((set) => (result.sets[set]?.step ? [{ set, step: result.sets[set].step }] : [])) : [], one = steps.length === 1
    const each = one ? steps[0]!.step.each : [], length = steps[0]?.step.mean.length ?? 0
    return {
      data: [Array.from({ length }, (_, i) => (i * 1000) / result!.rate), new Array<number>(length).fill(1), ...each.map((e) => Array.from(e)), ...steps.map((s) => Array.from(s.step.mean))],
      series: [
        { label: '', color: '--t3', width: 1, dash: [4, 4], helper: true }, ...each.map(() => ({ label: '', color: '--t3', width: 1, alpha: 0.25, helper: true })),
        ...steps.map((s) => ({ label: one ? 'Response' : `Set ${s.set + 1}`, color: plotColor(s.set), width: 2.5 })),
      ],
      items: steps.map((s) => ({ label: one ? '' : `Set ${s.set + 1}`, color: plotColor(s.set), text: statsText(s.step.stats) ?? '' })),
    }
  }, [result, on])
  return (
    <section className="col g4 la-graph" aria-label="Step response">
      <div className="fx g10"><span className="b s12 lt-name" data-tip="Worked out where the target goes over 20. The faint lines are parts of the flight, and the thick one is their mean.">Step response</span>{items.some((i) => i.label || i.text) && <PlotLegend items={items} />}</div>
      {items.length > 0 ? <TimePlot still label="Step response" data={data} series={series} left={[0, 2]} xText={(x, exact) => `${exact ? x.toFixed(1) : Math.round(x)} ms`} yRoom={YROOM} yText={(y) => String(significant(y, 3))} />
        : <div className="grow la-none t3 s12">{result && `The target never goes over 20 ${axis.unit}`}</div>}
    </section>
  )
}

/** The parameters each part of the flight was flown with, those that changed in bold. */
function Sets({ axis, size, off, onOff }: { axis: PidAxis; size: number; off: readonly number[]; onOff: (off: readonly number[]) => void }) {
  const names = PID_PARAMS.filter((n) => axis.sets.some((s) => n in s.values)), many = axis.sets.length > 1
  return (
    <Card title={axis.prefix.slice(0, -1)} className="lt-wide">
      <Table dense sticky label="Parameters" columns={`${many ? '64px 128px ' : ''}repeat(${names.length},minmax(56px,1fr))`} heads={[...(many ? ['Set', 'Time'] : []), ...names]}>
        {axis.sets.map((s, i) => (
          <Tr key={i} off={(s.longest ?? 0) < size} cells={[
            ...(many ? [
              <Checkbox key="on" checked={!off.includes(i) && (s.longest ?? 0) >= size} disabled={(s.longest ?? 0) < size} onChange={(on) => onOff(on ? off.filter((n) => n !== i) : [...off, i])}>{i + 1} <PlotKey color={plotColor(i)} /></Checkbox>,
              <span key="t" className="n">{sinceText(Math.round(Math.max(s.from, axis.from) / 1000), false)} – {sinceText(Math.round(Math.min(s.to, axis.to) / 1000), false)}</span>,
            ] : []),
            ...names.map((n) => <span key={n} className={i > 0 && s.values[n] !== axis.sets[i - 1]!.values[n] ? 'n b cy' : 'n'}>{n in s.values ? paramText(s.values[n]!) : '–'}</span>),
          ]} />
        ))}
      </Table>
    </Card>
  )
}
