/** What a vehicle's gyro filters and rate controllers make of each frequency, by their parameters. ArduPilot's Filter Tool. */
import '../analysis.css'
import './review.css'
import { useMemo, useState, type ReactNode } from 'react'
import {
  chained, frequencySteps, harmonicNotch, lowPass, NOTCH_MODE, pidTransfer, respond, through, type Biquad, type Stage,
} from '@tgcs/core/logs/filters.ts'
import { Button, Card, KeyValue, NumberField, Segmented, showMessage } from '../../components/index.ts'
import { plotColor } from '../../plots/index.ts'
import { useParams } from '../../stores/index.ts'
import { LocalParam } from './LocalParam.tsx'
import { AXES, NOTCH_START, notchOf, NOTCHES, openParams, PID_ENDS, pidOf, saveParams, setValue, takeParams, useFilterTool, type Axis } from './filter-params.ts'
import { LookFields, PartsTick, ResponseGraphs, type ResponseLine } from './Response.tsx'

const NAMES = ['First notch', 'Second notch']
const axes = Object.keys(AXES) as Axis[]

export default function FilterTool() {
  const { values, pids, gyroRate, look, parts } = useFilterTool()
  const [about, setAbout] = useState<'filters' | 'pids'>('filters')
  const [axis, setAxis] = useState<Axis>('Roll')
  const [filtered, setFiltered] = useState(false)
  const vehicle = useParams()
  const take = (from: ReadonlyMap<string, number>) => takeParams(from) || void showMessage('Load', 'It has no filter parameters')
  const load = async () => {
    const file = await openParams()
    if (file) take(file)
  }
  const shown = Object.keys(values).filter((n) => (about === 'filters' ? n.startsWith('INS_') : n.startsWith(pids)))
  return (
    <div className="col g8 la">
      <div className="fx g10 wrap">
        <Segmented look="accent" label="Filter Tool" value={about} onChange={setAbout} options={[{ value: 'filters', label: 'Gyro filters' }, { value: 'pids', label: 'PIDs' }]} />
        {about === 'pids' && <Segmented look="panel" label="Axis" value={axis} onChange={setAxis} options={axes.map((a) => ({ value: a, label: a }))} />}
        <span className="grow" />
        <Button size="small" disabled={!vehicle.has('INS_GYRO_FILTER')} onClick={() => take(new Map([...vehicle].map(([n, p]) => [n, p.value])))}>From vehicle</Button>
        <Button size="small" onClick={() => void load()}>Load</Button>
        <Button size="small" onClick={() => void saveParams(about === 'filters' ? 'filter.param' : 'pid.param', shown.map((n) => [n, values[n]!]))}>Save</Button>
      </div>
      <LookFields phase look={look} onChange={(look) => useFilterTool.setState({ look })}>
        <PartsTick on={parts} onChange={(parts) => useFilterTool.setState({ parts })}>{about === 'filters' ? 'Each filter' : 'Each part'}</PartsTick>
        {about === 'pids' && <PartsTick on={filtered} onChange={setFiltered}>With gyro filters</PartsTick>}
      </LookFields>
      <div className="fx g10 grow lt-main">
        {about === 'filters' ? <Filters /> : <Pids axis={axis} filtered={filtered} />}
        <div className="col g8 lt-side">
          {about === 'filters' ? <>
            <Card title="Gyro">
              <Amount name="Sample rate" unit="Hz" least={100} value={gyroRate} onChange={(gyroRate) => useFilterTool.setState({ gyroRate })} />
              <Local name="INS_GYRO_FILTER" />
            </Card>
            {NOTCHES.map((n, i) => <Card key={n} title={NAMES[i]}>{Object.keys(NOTCH_START).filter((end) => end === 'ENABLE' || values[`${n}ENABLE`]! > 0).map((end) => <Local key={end} name={n + end} />)}</Card>)}
            <Following />
          </> : <>
            <Card title="Loop rate"><Local name="SCHED_LOOP_RATE" /></Card>
            <Card title={axis}>{PID_ENDS.map((end) => <Local key={end} name={`${pids}${AXES[axis]}_${end}`} />)}</Card>
          </>}
        </div>
      </div>
    </div>
  )
}
const Local = ({ name }: { name: string }) => <LocalParam name={name} value={useFilterTool((s) => s.values[name] ?? 0)} onChange={(v) => setValue(name, v)} />
const Amount = ({ name, unit, value, least = 0, step = 1, onChange }: { name: string; unit?: ReactNode; value: number; least?: number; step?: number; onChange: (value: number) => void }) =>
  <KeyValue name={name}><NumberField small aria-label={name} width={150} min={least} step={step} unit={unit} value={value} onChange={onChange} /></KeyValue>

/** What the notches that follow something are worked out at. */
function Following() {
  const { values, now } = useFilterTool()
  const on = NOTCHES.map((n) => notchOf(values, n)).filter((p) => p.enable > 0)
  const follows = (...modes: number[]) => on.some((p) => modes.includes(p.mode))
  const set = (some: Partial<typeof now>) => useFilterTool.setState({ now: { ...now, ...some } })
  const rows = [
    follows(NOTCH_MODE.throttle) && <Amount key="t" name="Throttle" step={0.05} value={now.throttle} onChange={(throttle) => set({ throttle })} />,
    follows(NOTCH_MODE.esc) && <Amount key="e" name="ESC RPM" step={100} value={now.escRpm} onChange={(escRpm) => set({ escRpm })} />,
    follows(NOTCH_MODE.esc) && <Amount key="m" name="Motors" least={1} value={now.motors} onChange={(motors) => set({ motors })} />,
    follows(NOTCH_MODE.rpm1) && <Amount key="1" name="RPM1" step={100} value={now.rpm1} onChange={(rpm1) => set({ rpm1 })} />,
    follows(NOTCH_MODE.rpm2) && <Amount key="2" name="RPM2" step={100} value={now.rpm2} onChange={(rpm2) => set({ rpm2 })} />,
  ].filter(Boolean)
  return rows.length > 0 && <Card title="Notches follow">{rows}</Card>
}

const stage = (rate: number, filters: readonly Biquad[]): Stage => ({ rate, transfer: chained(filters.map(through)) })
function useGyroFilters(): { name: string; filters: Biquad[] }[] {
  const { values, gyroRate, now } = useFilterTool()
  return useMemo(() => {
    const low = lowPass(gyroRate, values['INS_GYRO_FILTER'] ?? 0)
    return [...NOTCHES.map((n, i) => ({ name: NAMES[i]!, filters: harmonicNotch(gyroRate, notchOf(values, n), now) })), { name: 'Low pass', filters: low ? [low] : [] }].filter((f) => f.filters.length > 0)
  }, [values, gyroRate, now])
}
function Filters() {
  const { gyroRate, look, parts } = useFilterTool()
  const filters = useGyroFilters()
  const freq = useMemo(() => frequencySteps(gyroRate / 20_000, gyroRate * 0.4999), [gyroRate])
  const lines = useMemo((): ResponseLine[] => [
    { label: 'Combined', color: plotColor(0), response: respond(freq, [stage(gyroRate, filters.flatMap((f) => f.filters))]) },
    ...(parts && filters.length > 1 ? filters.map((f, i) => ({ label: f.name, color: plotColor(i + 1), width: 1.5, response: respond(freq, [stage(gyroRate, f.filters)]) })) : []),
  ], [freq, gyroRate, filters, parts])
  return <ResponseGraphs name="Gyro filters" freq={freq} lines={lines} look={look} />
}
function Pids({ axis, filtered }: { axis: Axis; filtered: boolean }) {
  const { values, pids, gyroRate, look, parts } = useFilterTool()
  const filters = useGyroFilters()
  const rate = values['SCHED_LOOP_RATE'] || 400
  const freq = useMemo(() => frequencySteps(rate / 8000, rate * 0.4999), [rate])
  const lines = useMemo((): ResponseLine[] => {
    const c = pidTransfer(rate, pidOf(values, pids, axis)), gyro = filtered ? [stage(gyroRate, filters.flatMap((f) => f.filters))] : []
    const of = (transfer: typeof c.all, ...more: Stage[]) => respond(freq, [{ rate, transfer }, ...more])
    return [
      { label: 'Combined', color: plotColor(0), response: of(c.all, ...gyro) },
      ...(parts ? [
        ...(filtered ? [{ label: 'Gyro filters', response: respond(freq, gyro) }] : []),
        { label: 'P', response: of(c.p) }, { label: 'I', response: of(c.i) }, { label: 'D', response: of(c.d) },
      ].map((l, i) => ({ ...l, color: plotColor(i + 1), width: 1.5 })) : []),
    ]
  }, [freq, rate, values, pids, axis, filtered, gyroRate, filters, parts])
  return <ResponseGraphs name={`${axis} PID`} freq={freq} lines={lines} look={look} />
}
