/** What the gyro filters of a flight did to its vibration, and what others would have done. ArduPilot's Filter Review. */
import { useMemo, useState } from 'react'
import type { FilterReview as Result, FilterSettings, GyroInfo, OpenLogInfo } from '@tgcs/core/api/services-logs.ts'
import { foldDown } from '@tgcs/core/logs/filter-review.ts'
import { busOf, typeOf } from '@tgcs/core/setup/device-id.ts'
import { significant } from '@tgcs/core/util/number.ts'
import { Button, Card, Checkbox, KeyValue, Select } from '../../components/index.ts'
import { joinColumns, PlotLegend, plotColor, TimePlot, type PlotBand, type PlotMark, type PlotSeries, type Range } from '../../plots/index.ts'
import { services } from '../../stores/index.ts'
import { showWindow } from '../../windows/WindowHost.tsx'
import { useAsked, useLogParams } from '../use-log.ts'
import { NOTCHES, notchOf, NOTCH_START, openParams, saveParams, takeParams, useFilterTool, type Values } from './filter-params.ts'
import { LocalParam } from './LocalParam.tsx'
import { frequencyAxis, UnitFields, type Look } from './Response.tsx'
import { inMs, Overview, ReviewShell, useReview, useWorked, YROOM } from './shared.tsx'
import { Waterfall } from './Waterfall.tsx'

const SIZES = [7, 8, 9, 10, 11, 12, 13].map((n) => 2 ** n)
const HINT = 'Open a log of a flight with raw IMU data or batches of gyro samples'
const SCALES = [{ value: 'db', label: 'dB' }, { value: 'linear', label: 'Linear' }, { value: 'power', label: 'dB/Hz' }] as const
type Scale = (typeof SCALES)[number]['value']
const FOLDS = [{ value: 'hide', label: 'Hide' }, { value: 'show', label: 'Show' }, { value: 'only', label: 'Only' }] as const
/** dB: less is as good as nothing, and a graph down to it would show little else */
const SILENT = -120
type Fold = (typeof FOLDS)[number]['value']
const AXES = ['X', 'Y', 'Z'] as const
/** As the log has it before and after the vehicle's filters, and after those at the side. */
const STAGES = { before: { label: 'Before', width: 1, alpha: 0.65 }, after: { label: 'After', width: 2 }, estimate: { label: 'Estimated', dash: [7, 4], width: 1.5 } } as const
type Stage = keyof typeof STAGES
const stages = Object.keys(STAGES) as Stage[]
const ALL_NOTCHES = [...NOTCHES, 'INS_HNTC3_', 'INS_HNTC4_'], NAMES = ['First notch', 'Second notch', 'Third notch', 'Fourth notch']
const notchColor = (i: number) => plotColor(i + 3)
interface Shown { scale: Scale; fold: Fold; look: Pick<Look, 'log' | 'rpm'> }

export default function FilterReview() {
  const review = useReview(), { info } = review
  const gyros = useAsked<GyroInfo | undefined>(info?.id, true, (id) => services.call('logs.gyros', { id }), undefined), params = useLogParams(info?.id)
  const [asked, setAsked] = useState<{ kind?: 'batch' | 'raw'; sensor?: number; size?: number }>({})
  const [shown, setShown] = useState<Shown>({ scale: 'db', fold: 'hide', look: { log: false, rpm: false } })
  const kinds = (['raw', 'batch'] as const).filter((k) => gyros?.sources.some((s) => s.kind === k)), kind = kinds.find((k) => k === asked.kind) ?? kinds[0]
  const sensors = [...new Set(gyros?.sources.filter((s) => s.kind === kind).map((s) => s.sensor))].sort()
  const sensor = sensors.find((s) => s === asked.sensor) ?? sensors.find((s) => s === gyros?.primary) ?? sensors[0]
  const size = asked.size ?? 1024, ready = info && gyros && kind && sensor !== undefined && params.length > 0
  const chip = (i: number) => { const id = gyros?.ids[i]; return id ? `${typeOf('INS_GYR_ID', id)} ${busOf(id)}` : undefined }
  return (
    <ReviewShell review={review} hint={HINT} missing={gyros && !kinds.length ? 'The log has no raw IMU data and no batches of gyro samples.' : undefined} busy={info && !gyros ? -1 : undefined} tools={<>
      <Select small label="Gyro" width={150} disabled={!sensors.length} placeholder="Gyro" value={sensor} onChange={(sensor) => setAsked({ ...asked, sensor })} options={sensors.map((s) => ({ value: s, label: `Gyro ${s + 1}`, hint: chip(s) }))} />
      {kinds.length > 1 && <Select small label="Data" width={130} value={kind} onChange={(kind) => setAsked({ ...asked, kind })} options={[{ value: 'raw', label: 'Raw IMU data' }, { value: 'batch', label: 'Batch samples' }]} />}
      <label className="fx g6 s12" data-tip="How many are worked out at a time. More tell close frequencies apart, and fewer even out the noise.">Samples
        <Select small label="Samples" width={86} value={size} onChange={(size) => setAsked({ ...asked, size })} options={SIZES.map((v) => ({ value: v, label: String(v) }))} /></label>
      <label className="fx g6 s12">Magnitude<Select small label="Magnitude" width={92} value={shown.scale} onChange={(scale) => setShown({ ...shown, scale })} options={SCALES} /></label>
      <UnitFields look={shown.look} onChange={(look) => setShown({ ...shown, look })} />
      <label className="fx g6 s12" data-tip="What is faster than half the loop rate is seen by the loop as something slower. Show adds it, and Only leaves the rest out.">Aliasing<Select small label="Aliasing" width={84} value={shown.fold} onChange={(fold) => setShown({ ...shown, fold })} options={FOLDS} /></label>
    </>}>
      {ready && <Gyro key={info.id} info={info} gyros={gyros} kind={kind} sensor={sensor} size={size} shown={shown} logged={Object.fromEntries(params.map((p) => [p.name, p.value]))} />}
    </ReviewShell>
  )
}

/** The filters' parameters of a log, and those it hasn't got as the vehicle has them without one. */
const filtersOf = (logged: Values): Values => ({
  INS_GYRO_FILTER: logged['INS_GYRO_FILTER'] ?? 20, SCHED_LOOP_RATE: logged['SCHED_LOOP_RATE'] ?? 400,
  ...Object.fromEntries(ALL_NOTCHES.filter((n, i) => i < 2 || `${n}ENABLE` in logged).flatMap((n) => Object.entries({ ...NOTCH_START, ESCMSK: 0 }).map(([end, value]) => [n + end, logged[n + end] ?? value]))),
})
function Gyro({ info, gyros, kind, sensor, size, shown, logged }: { info: OpenLogInfo; gyros: GyroInfo; kind: 'batch' | 'raw'; sensor: number; size: number; shown: Shown; logged: Values }) {
  const { id } = info, all = useMemo((): Range => [info.start / 1000, info.end / 1000], [info])
  const [view, setView] = useState<Range | undefined>(() => gyros.flight && [gyros.flight[0] / 1000, gyros.flight[1] / 1000])
  const [values, setValues] = useState(() => filtersOf(logged))
  const [version, setVersion] = useState(gyros.version)
  const settings = useMemo((): FilterSettings => ({
    lowPass: values['INS_GYRO_FILTER']!, version,
    notches: ALL_NOTCHES.filter((n) => `${n}ENABLE` in values).map((n) => ({ ...notchOf(values, n), escMask: version >= 4 ? values[`${n}ESCMSK`]! : 0 })),
  }), [values, version])
  const what = `${id} ${kind} ${sensor} ${size}`, { value: result, busy, error } = useWorked(what, JSON.stringify([view, settings]), (o) => services.call('logs.filterReview', { id, kind, sensor, size, settings, ...inMs(view) }, o))
  const [off, setOff] = useState<readonly number[]>([])
  const notches = settings.notches.map((p, i) => ({ i, p, label: `Notch ${i + 1}`, color: notchColor(i), hidden: off.includes(i) })).filter(({ p }) => p.enable > 0)
  const on = notches.filter((n) => !n.hidden)
  const missing = notches.filter(({ i }) => result?.notches[i]?.missing)
  const toTool = () => {
    const { now } = useFilterTool.getState(), m = result?.mean
    takeParams(new Map(Object.entries({ ...logged, ...values })), { ...(result && { gyroRate: Math.round(result.rate) }), now: { ...now, ...Object.fromEntries(Object.entries(m ?? {}).map(([k, v]) => [k, significant(v, 3)])) } })
    showWindow('filter-tool')
  }
  const load = async () => {
    const file = await openParams()
    if (file) setValues((v) => Object.fromEntries(Object.entries(v).map(([n, x]) => [n, file.get(n) ?? x])))
  }
  return (
    <>
      <Overview info={info} all={all} view={view} onView={setView} />
      <div className="fx g8 grow lt-main">
        <div className="lt-page grow">
          <Spectrum result={result} shown={shown} loopRate={values['SCHED_LOOP_RATE']!} notches={notches} busy={busy !== undefined} error={error} onNotch={(i) => setOff((o) => (o.includes(i) ? o.filter((n) => n !== i) : [...o, i]))} />
          <Bode result={result} shown={shown} />
          <Over key={what} id={id} kind={kind} sensor={sensor} size={size} settings={settings} result={result} all={all} view={view} onView={setView} notches={on} />
        </div>
        <div className="col g8 lt-side">
          <div className="fx g6 wrap">
            <Button size="small" tip="Open these filters in Filter Tool" onClick={toTool}>Filter Tool</Button>
            <Button size="small" onClick={() => void load()}>Load</Button>
            <Button size="small" onClick={() => void saveParams('filter.param', Object.entries(values))}>Save</Button>
            <Button size="small" disabled={Object.entries(filtersOf(logged)).every(([n, v]) => values[n] === v)} onClick={() => setValues(filtersOf(logged))}>As logged</Button>
          </div>
          <Card title="Filters">
            {['INS_GYRO_FILTER', 'SCHED_LOOP_RATE'].map((n) => <Local key={n} name={n} values={values} logged={logged} onChange={setValues} />)}
            <KeyValue name="Version" tip="Of the firmware’s filters. From 2 on a notch fades out below its lowest frequency."><Select small label="Version" width={150} value={version} onChange={setVersion} options={[1, 2, 3, 4].map((v) => ({ value: v, label: String(v) }))} /></KeyValue>
          </Card>
          {ALL_NOTCHES.map((n, i) => `${n}ENABLE` in values && (
            <Card key={n} title={NAMES[i]} end={missing.some((m) => m.i === i) && <span className="yl s12">Not in the log</span>}>
              {Object.keys(NOTCH_START).filter((end) => end === 'ENABLE' || values[`${n}ENABLE`]! > 0).concat(version >= 4 && values[`${n}ENABLE`]! > 0 && values[`${n}MODE`] === 3 ? ['ESCMSK'] : [])
                .map((end) => <Local key={end} name={n + end} like={NOTCHES[0] + end} values={values} logged={logged} onChange={setValues} />)}
            </Card>
          ))}
        </div>
      </div>
    </>
  )
}
const Local = ({ name, like, values, logged, onChange }: { name: string; like?: string; values: Values; logged: Values; onChange: (set: (v: Values) => Values) => void }) =>
  <LocalParam name={name} like={like} value={values[name]!} changed={name in logged && values[name] !== logged[name]} onChange={(x) => onChange((v) => ({ ...v, [name]: x }))} />

type Notches = readonly { i: number; label: string; color: string; hidden: boolean }[]
function Spectrum({ result, shown: { scale, fold, look }, loopRate, notches, busy, error, onNotch }: { result: Result | undefined; shown: Shown; loopRate: number; notches: Notches; busy: boolean; error: string | undefined; onNotch: (i: number) => void }) {
  const there = stages.filter((s) => result?.[s]), [hidden, setHidden] = useState<readonly string[]>([])
  // what was logged says more than an estimate of it
  const usual = there.includes('after') ? ['estimate'] : [], [touched, setTouched] = useState(false), out = touched ? hidden : usual
  const toggle = (k: string) => {
    setHidden(out.includes(k) ? out.filter((x) => x !== k) : [...out, k])
    setTouched(true)
  }
  const x = useMemo(() => frequencyAxis(look), [look]), off = out.join()
  const { data, series } = useMemo(() => {
    const skip = off.split(','), lines = there.flatMap((s) => AXES.map((a, i) => ({ s, a, i }))).filter((l) => !skip.includes(l.s) && !skip.includes(l.a))
    const first = look.log ? 1 : 0, of = (v: number) => (scale === 'linear' ? v : Math.max(SILENT, (scale === 'db' ? 20 : 10) * Math.log10(v)))
    const ys = lines.map((l) => {
      const y = result![l.s]![scale === 'power' ? 'power' : 'amplitude'][l.i]!
      return fold === 'hide' ? { freq: result!.freq, x: y } : foldDown(result!.freq, y, loopRate, fold === 'only')
    })
    return {
      data: [Array.from((ys[0]?.freq ?? new Float64Array(0)).subarray(first), x.x), ...ys.map((y) => Array.from(y.x.subarray(first), of))],
      series: lines.map((l): PlotSeries => { const { label, ...style } = STAGES[l.s]; return { ...style, dash: 'dash' in style ? [...style.dash] : undefined, label: `${label} ${l.a}`, color: plotColor(l.i) } }),
    }
  }, [result, off, scale, fold, look, loopRate, x])
  const { marks, bands } = useMemo(() => {
    const marks: PlotMark[] = [], bands: PlotBand[] = [], lowest = look.log ? 1e-3 : 0
    for (const n of notches) if (!n.hidden) for (const h of result?.notches[n.i]?.harmonics ?? []) {
      marks.push({ x: x.x(Math.max(lowest, h.mean)), color: n.color, label: h.harmonic === 1 ? n.label : `×${h.harmonic}`, row: n.i })
      bands.push({ from: x.x(Math.max(lowest, h.from)), to: x.x(Math.max(lowest, h.to)), color: n.color })
    }
    return { marks, bands }
  }, [notches, result, look, x])
  return (
    <section className="col g4 la-graph lt-wide" aria-label="Frequencies">
      <div className="fx g10 wrap">
        <span className="b s12 lt-name">Frequencies</span>
        {result && <span className="t3 s12">{Math.round(result.rate)} Hz, {(result.rate / result.size).toFixed(2)} Hz apart</span>}
        {result?.usable !== undefined && result.usable < 0.9 && <span className="yl s12" data-tip="The rest has samples missing, or too few in a row for so many at a time.">{Math.round(result.usable * 100)}% usable</span>}
        <PlotLegend items={there.map((s) => ({ label: STAGES[s].label, color: '--t2', dash: 'dash' in STAGES[s], hidden: out.includes(s) }))} onToggle={(i) => toggle(there[i]!)} />
        {there.length > 0 && <PlotLegend items={AXES.map((a, i) => ({ label: a, color: plotColor(i), hidden: out.includes(a) }))} onToggle={(i) => toggle(AXES[i]!)} />}
        {notches.length > 0 && <PlotLegend items={notches} onToggle={(i) => onNotch(notches[i]!.i)} />}
      </div>
      {series.length > 0 && !result?.empty ? <TimePlot label="Frequencies" data={data} series={series} marks={marks} bands={bands} xText={x.text} xLabel={x.label} {...(x.ticks && { xTicks: x.ticks })} yRoom={YROOM} yText={(y) => String(significant(y, 3))} />
        : <div className="grow la-none t3 s12">{error ?? (busy ? '' : result?.empty ? 'No gyro samples in this part of the flight' : 'Nothing to show')}</div>}
    </section>
  )
}

/** What the filters let through, and how late: the mean of what is looked at, between the least and the most. */
function Bode({ result, shown: { look } }: { result: Result | undefined; shown: Shown }) {
  const x = useMemo(() => frequencyAxis(look), [look]), [view, setView] = useState<Range>()
  const { gain, phase } = useMemo(() => {
    const b = result?.bode, freq = b ? Array.from(b.freq, x.x) : [], db = (v: number) => Math.max(SILENT, 20 * Math.log10(v)), same = (v: number) => v
    const of = (l: Result['bode']['gain'] | undefined, f: (v: number) => number) => [freq, ...(l ? [Array.from(l.least, f), Array.from(l.most, f), Array.from(l.mean, f)] : [[], [], []])]
    return { gain: of(b?.gain, db), phase: of(b?.phase, same) }
  }, [result, x])
  const edge = { label: '', color: '--cy', width: 1, alpha: 0.35, helper: true }, same = { view, onView: setView, sync: 'bode', xText: x.text, xLabel: x.label, yRoom: YROOM, ...(x.ticks && { xTicks: x.ticks }) }
  const series = (label: string) => [edge, edge, { label, color: '--cy', width: 2 }]
  return (
    <>
      <section className="col g4 la-graph" aria-label="Attenuation"><span className="b s12">Attenuation</span><TimePlot {...same} label="Attenuation" data={gain} series={series('Attenuation')} yText={(y) => `${significant(y, 3)} dB`} /></section>
      <section className="col g4 la-graph" aria-label="Phase"><span className="b s12">Phase</span><TimePlot {...same} label="Phase" data={phase} series={series('Phase')} yText={(y) => `${significant(y, 3)}°`} /></section>
    </>
  )
}

/** One axis over time, with where the notches were over it. */
function Over({ id, kind, sensor, size, settings, result, notches, ...plot }: {
  id: string; kind: 'batch' | 'raw'; sensor: number; size: number; settings: FilterSettings; result: Result | undefined; notches: Notches; all: Range; view: Range | undefined; onView: (v: Range | undefined) => void
}) {
  const [asked, setStage] = useState<Stage>('before'), [axis, setAxis] = useState(0), [logged, setLogged] = useState(false)
  const there = stages.filter((s) => result?.[s]), stage = there.includes(asked) ? asked : there[0]
  // the samples are read once, for the spectrum
  const { value: picture } = useWorked(stage && `${stage} ${axis}`, stage === 'estimate' ? JSON.stringify(settings) : '', (o) =>
    services.call('logs.gyroSpectrogram', { id, kind, sensor, size, axis, after: stage === 'after', ...(stage === 'estimate' && { settings }) }, o))
  const { data, lines } = useMemo(() => {
    const tracks = notches.flatMap((n) => {
      const r = result?.notches[n.i], own = (r?.lines ?? []).flatMap((l) => r!.harmonics.map((h) => ({ x: l.x, y: Array.from(l.y, (f) => Math.max(f * h.harmonic, h.least)), name: n.label, color: n.color, harmonic: h.harmonic })))
      const seen = logged ? (result?.logged[n.i] ?? []).map((l) => ({ x: l.x, y: Array.from(l.y), name: 'Logged', color: '--t1', harmonic: 1 })) : []
      return [...own, ...seen]
    })
    return {
      data: joinColumns(tracks.map((t) => ({ x: Array.from(t.x, (v) => v / 1000), y: t.y }))),
      lines: tracks.map((t): PlotSeries => ({ label: t.harmonic === 1 ? t.name : `${t.name} ×${t.harmonic}`, color: t.color, width: 1.5, dash: t.name === 'Logged' ? [4, 4] : undefined })),
    }
  }, [result, notches, logged])
  return (
    <section className="col g4 la-graph lt-wide lt-tall" aria-label="Spectrogram">
      <div className="fx g10">
        <span className="b s12 grow">Spectrogram</span>
        {result?.logged.some((l) => l.length > 0) && <Checkbox checked={logged} onChange={setLogged}>Logged notches</Checkbox>}
        <Select small label="Signal" width={110} value={stage} onChange={setStage} options={there.map((s) => ({ value: s, label: STAGES[s].label }))} />
        <Select small label="Axis" width={64} value={axis} onChange={setAxis} options={AXES.map((a, i) => ({ value: i, label: a }))} />
      </div>
      <Waterfall label="Spectrogram" r={picture} {...plot} sync="spectrogram" lines={lines} data={data} />
    </section>
  )
}
