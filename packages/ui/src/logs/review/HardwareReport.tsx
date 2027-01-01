/** What a log tells of the vehicle's parts, and how they fared. ArduPilot's Hardware Report. */
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import type { HardwareGraph, HardwareReport as Report, HardwareSensor, LogFormatName, OpenLogInfo, SensorFact } from '@tgcs/core/api/services-logs.ts'
import { sensorsOf, outputsOf } from '@tgcs/core/logs/hardware.ts'
import { isChanged, PARAM_GROUPS, sharedParams } from '@tgcs/core/logs/param-groups.ts'
import type { LogParam } from '@tgcs/core/logs/query.ts'
import { choicesOf } from '@tgcs/core/params/metadata.ts'
import { addressOf, busOf, typeOf } from '@tgcs/core/setup/device-id.ts'
import { formatParam } from '@tgcs/core/params/files.ts'
import { significant } from '@tgcs/core/util/number.ts'
import { Button, Card, Checkbox, cx, Icon, KeyValue, LinkButton, Segmented, Table, Tag, toast, Tr, working } from '../../components/index.ts'
import { toClipboard } from '../../components/clipboard.ts'
import { sizeText } from '../../fly/tlogs/log-index.ts'
import { openPage } from '../../help/UpdatesCard.tsx'
import { useMeta } from '../../params/index.ts'
import { joinColumns, PlotLegend, plotColor, TimePlot, type PlotSeries, type Range } from '../../plots/index.ts'
import { services } from '../../stores/index.ts'
import { sinceText } from '../model.ts'
import { fileName } from '../open.tsx'
import { useLogParams } from '../use-log.ts'
import { openParams, saveParams } from './filter-params.ts'
import { ReviewShell, SINCE, useReview, useWorked, YROOM } from './shared.tsx'

const KINDS: Record<HardwareSensor['kind'], string> = { imu: 'IMU', compass: 'Compass', baro: 'Barometer', airspeed: 'Airspeed sensor', gps: 'GPS', rangefinder: 'Rangefinder', flow: 'Optical flow', visual: 'Visual odometry' }
const FACTS: Record<SensorFact, string> = {
  use: 'In use', external: 'External', calibrated: 'Calibrated', ironCalibrated: 'Iron calibrated', motorCalibrated: 'Motor calibrated', windCompensated: 'Wind compensated', healthy: 'Healthy', accelCalibrated: 'Accelerometer calibrated', gyroCalibrated: 'Gyro calibrated',
  accelWarm: 'Accelerometer temperature calibrated', gyroWarm: 'Gyro temperature calibrated', accelHealthy: 'Accelerometer healthy', gyroHealthy: 'Gyro healthy',
}
const isHealth = (f: SensorFact) => f === 'healthy' || f === 'accelHealthy' || f === 'gyroHealthy'
const COPROCESSOR = { status: 'Status read errors', autopilot: 'Autopilot errors', iomcu: 'IOMCU errors', delayed: 'Delayed packets' } as const
const HINT = 'Open a log to see the vehicle’s parts and how they fared'
const PAGES = [{ value: 'parts', label: 'Parts' }, { value: 'graphs', label: 'Graphs' }, { value: 'params', label: 'Parameters' }, { value: 'log', label: 'Log' }] as const
type Page = (typeof PAGES)[number]['value']

/** The log's firmware, which its parameters are of. */
const Log = createContext<OpenLogInfo | undefined>(undefined)
/** A parameter's value by its name in the documentation, or in that of another that is `like` it. */
function useNames(): (param: string, value: number, like?: string) => string {
  const meta = useMeta(useContext(Log))
  return (param, value, like) => choicesOf(meta(param) ?? (like ? meta(like) : undefined))?.all.find((c) => c.value === value)?.name ?? String(value)
}

const Cards = ({ children }: { children: ReactNode }) => <div className="lt-cards grow"><div>{children}</div></div>

export default function HardwareReport() {
  const review = useReview(), { info } = review, [page, setPage] = useState<Page>('parts'), [file, setFile] = useState<ReadonlyMap<string, number>>()
  const { value: report, busy, error } = useWorked(info?.id, '', (o) => services.call('logs.hardware', { id: info!.id }, o)), params = useLogParams(info?.id)
  const load = async () => {
    const values = await openParams()
    if (values) setFile(values)
  }
  const tools = <>
    <Button size="small" tip="See the parts in a parameter file" onClick={() => void load()}>Open Parameters</Button>
    {file ? <Button size="small" onClick={() => setFile(undefined)}>Close Parameters</Button> : report && <Segmented look="accent" label="Show" value={page} onChange={setPage} options={PAGES} />}
  </>
  if (file) return <div className="col g8 la"><div className="fx g10 wrap">{tools}</div><FileParts params={file} /></div>
  return (
    <ReviewShell review={review} hint={HINT} missing={error} busy={busy} tools={tools}>
      {report && info && <Log value={info}>{page === 'parts' ? <Parts report={report} /> : page === 'graphs' ? <Graphs info={info} report={report} /> : page === 'params' ? <Params params={params} name={info.name} /> : <LogParts report={report} path={review.path!} />}</Log>}
    </ReviewShell>
  )
}
function FileParts({ params }: { params: ReadonlyMap<string, number> }) {
  const sensors = useMemo(() => sensorsOf(params), [params]), outputs = useMemo(() => outputsOf(params), [params])
  return <Cards>{sensors.length + outputs.length === 0 ? <Card><span className="t3">There are no parts in this file</span></Card> : <><Sensors sensors={sensors} /><Outputs outputs={outputs} /></>}</Cards>
}

function Parts({ report }: { report: Report }) {
  const nameOf = useNames(), { vehicle, hash } = report
  const warnings = [...(report.watchdogs.length ? ['The watchdog restarted it'] : []), ...(report.crashed ? ['The log has a crash dump'] : []), ...(report.unchecked ? ['Arming checks are off'] : [])]
  return (
    <Cards>
      {warnings.length > 0 && <Card title="Warnings">{warnings.map((w) => <span key={w} className="yl b">{w}</span>)}</Card>}
      {(report.firmware || vehicle || report.board) && (
        <Card title="Vehicle">
          {vehicle && <KeyValue name="Type" value={vehicle.name} />}
          {vehicle?.frame.map((f) => <KeyValue key={f.param} name={f.param} value={nameOf(f.param, f.value)} />)}
          {report.firmware && <KeyValue name="Firmware" value={report.firmware} />}
          {hash && <KeyValue name="Commit"><LinkButton onClick={() => openPage(`https://github.com/ArduPilot/ardupilot/commit/${hash}`)}>{hash}</LinkButton></KeyValue>}
          {report.system && <KeyValue name="System" value={report.system} />}
          {report.board && <KeyValue name="Board" value={report.board} />}
          {report.boardId !== undefined && <KeyValue name="Board ID" value={report.boardId} />}
        </Card>
      )}
      {report.errors.length > 0 && (
        <Card title="Internal errors">
          {report.errors.map((e) => <KeyValue key={`${e.time} ${e.line}`} name={e.errors.join(', ') || 'The same again'} tip={sinceText(e.time / 1000, true)} value={<>{e.count > 1 && `${e.count} × `}{`line ${e.line}`}</>} />)}
        </Card>
      )}
      {report.coprocessor && <Card title="IOMCU">{report.coprocessor.map((c) => <KeyValue key={c.what} name={COPROCESSOR[c.what]} value={<span className={c.count ? 'yl' : undefined}>{c.count.toLocaleString()}</span>} />)}</Card>}
      <Sensors sensors={report.sensors} />
      {report.nodes.map((n) => (
        <Card key={`${n.bus} ${n.node} ${n.uid} ${n.hash}`} title={n.name} end={<span className="t3 s12">{n.bus === undefined ? `Node ${n.node}` : `CAN ${n.bus + 1}, node ${n.node}`}</span>}>
          <KeyValue name="Firmware" value={n.version} />
          <KeyValue name="Commit">{n.name.startsWith('org.ardupilot') ? <LinkButton onClick={() => openPage(`https://github.com/ArduPilot/ardupilot/commit/${n.hash}`)}>{n.hash}</LinkButton> : <span className="n">{n.hash}</span>}</KeyValue>
          <KeyValue name="ID" value={<span className="s12">{n.uid}</span>} />
        </Card>
      ))}
      <Outputs outputs={report.outputs} />
      {report.watchdogs.map((w, i) => (
        <Card key={w.line} title={`Watchdog ${i + 1}`} end={<Button size="small" tip="Copy it for ArduPilot’s decode_watchdog.py" onClick={() => toClipboard(w.line, 'Copied')}>Copy</Button>}>{w.rows.map(([name, value]) => <KeyValue key={name} name={name} value={value} />)}</Card>
      ))}
    </Cards>
  )
}

function Sensors({ sensors }: { sensors: readonly HardwareSensor[] }) {
  const nameOf = useNames(), placed = sensors.flatMap((s) => [...(s.position ? [{ name: nameText(s), at: s.position }] : []), ...(s.second ? [{ name: `${nameText(s)}, second`, at: s.second }] : [])])
  return (
    <>
      {sensors.map((s) => (
        <Card key={nameText(s)} title={nameText(s)} end={s.primary && <Tag tone="accent">Primary</Tag>}>
          {s.parts.map((d) => <KeyValue key={d.param} name={d.label ?? 'Sensor'} tip={d.param} value={[d.node ?? typeOf(d.param, d.id), busOf(d.id), addressOf(d.id)].filter(Boolean).join(', ')} />)}
          {s.type && <KeyValue name="Type" tip={s.type.param} value={nameOf(s.type.param, s.type.value, s.kind === 'gps' ? 'GPS_TYPE' : undefined)} />}
          {s.device && <KeyValue name="Found" value={s.device} />}
          {s.node && <KeyValue name="Node" value={s.node} />}
          {s.facts.length > 0 && <div className="lt-facts s12">{s.facts.map((f) => <span key={f.fact} className={cx('fx g6', !f.ok && (isHealth(f.fact) ? 'rd b' : 't3'))}><Icon name={f.ok ? 'check' : 'x'} size={13} className={f.ok ? 'gn' : undefined} label={f.ok ? 'Yes' : 'No'} />{FACTS[f.fact]}</span>)}</div>}
        </Card>
      ))}
      {placed.length > 0 && (
        <Card title="Positions" end={<span className="t3 s12">From the center of gravity, m</span>}>
          <Table dense label="Positions" columns="minmax(90px,1fr) 64px 64px 64px" heads={['Sensor', 'Forward', 'Right', 'Down']}>{placed.map((p) => <Tr key={p.name} cells={[p.name, ...p.at.map((v, i) => <span key={i} className="n">{significant(v, 3)}</span>)]} />)}</Table>
        </Card>
      )}
    </>
  )
}
const nameText = (s: HardwareSensor) => `${KINDS[s.kind]} ${s.number}`
function Outputs({ outputs }: { outputs: Report['outputs'] }) {
  const nameOf = useNames(), can = outputs.some((o) => o.can.length)
  if (!outputs.length) return null
  return (
    <Card title="Outputs">
      <Table dense label="Outputs" columns={can ? '48px minmax(90px,1fr) minmax(90px,1fr)' : '48px minmax(90px,1fr)'} heads={['Output', 'Function', ...(can ? ['DroneCAN'] : [])]}>
        {outputs.map((o) => <Tr key={o.output} off={o.function === 0} cells={[<span key="n" className="n">{o.output}</span>, nameOf('SERVO1_FUNCTION', o.function), ...(can ? [o.can.map((c) => `CAN ${c.driver}, ${c.as === 'esc' ? 'ESC' : c.as === 'servo' ? 'servo' : 'Himark servo'} ${c.number}`).join('; ')] : [])]} />)}
      </Table>
    </Card>
  )
}

function Graphs({ info, report }: { info: OpenLogInfo; report: Report }) {
  const all = useMemo((): Range => [info.start / 1000, info.end / 1000], [info]), [view, setView] = useState<Range>()
  return <div className="lt-page grow">{report.graphs.map((g) => <Graph key={g.name} graph={g} all={all} view={view} onView={setView} />)}</div>
}
function Graph({ graph: g, ...plot }: { graph: HardwareGraph; all: Range; view: Range | undefined; onView: (v: Range | undefined) => void }) {
  const nameOf = useNames(), [off, setOff] = useState<readonly string[]>([])
  const { data, series } = useMemo(() => {
    const ends = [Math.min(...g.lines.map((l) => l.x[0] ?? Infinity)), Math.max(...g.lines.map((l) => l.x.at(-1) ?? -Infinity))].map((t) => t / 1000)
    const level = (y: number) => ({ x: ends, y: [y, y] }), limit = g.limit === undefined ? [] : [level(g.limit)], least = g.least ? [level(g.least), level(-g.least)] : []
    return {
      // those that are on or off are drawn over each other, each a little higher
      data: joinColumns([...g.lines.map((l, i) => ({ x: Array.from(l.x, (t) => t / 1000), y: Array.from(l.y, (v) => (g.steps ? v * 0.7 + g.lines.length - 1 - i : v)) })), ...limit, ...least]),
      series: [...g.lines.map((l, i): PlotSeries => ({ label: l.label, color: plotColor(i), width: 1.5 })), ...limit.map((): PlotSeries => ({ label: 'Limit', color: '--t2', dash: [5, 4] })), ...least.map((): PlotSeries => ({ label: '', color: '--t2', alpha: 0, helper: true }))],
    }
  }, [g])
  const shown = series.map((s) => ({ ...s, hidden: off.includes(s.label) && !s.helper })), named = shown.filter((s) => !s.helper)
  const detail = [g.protocol !== undefined && nameOf('SERIAL1_PROTOCOL', g.protocol), g.detail, g.baud && `${g.baud.toLocaleString()} baud`, g.unit].filter(Boolean).join(', ')
  return (
    <section className="col g4 la-graph" aria-label={g.name}>
      <div className="fx g10 wrap">
        <span className="b s12 lt-name">{g.name}</span><span className="t3 s12 lt-name" data-tip={g.rough ? 'The limit is for the longest frames there can be. There is room for about twice as many.' : undefined}>{detail}</span>
        {(named.length > 1 || g.unit === '°C') && <PlotLegend items={named.map(({ label, color, hidden, dash }) => ({ label, color, hidden, dash: dash !== undefined }))} onToggle={(i) => { const { label } = named[i]!; setOff((o) => (o.includes(label) ? o.filter((x) => x !== label) : [...o, label])) }} />}
      </div>
      <TimePlot {...plot} {...SINCE} label={g.name} sync="hardware" series={shown} data={data} yRoom={YROOM + 16} yText={(y) => (g.steps ? '' : String(significant(y, 3)))} />
    </section>
  )
}

function Params({ params, name }: { params: readonly LogParam[]; name: string }) {
  const [also, setAlso] = useState<ReadonlySet<string>>(new Set()), [onlyChanged, setOnlyChanged] = useState(true), known = params.some((p) => p.default !== undefined)
  const changes = params.filter((p) => p.changes.length > 1 && !p.name.startsWith('STAT_')), base = name.replace(/\.[^.]*$/, ''), only = known && onlyChanged
  const save = (end: string, list: readonly LogParam[]) => void saveParams(`${base}${end}.param`, list.map((p) => [p.name, p.value] as const))
  const shared = sharedParams(params, also).filter((p) => !only || isChanged(p)), parts = [...new Set(PARAM_GROUPS.map((g) => g.part))]
  const count = (g: (typeof PARAM_GROUPS)[number]) => params.filter((p) => g.of.test(p.name) && (!only || isChanged(p))).length
  return (
    <Cards>
      <Card title="Save">
        <KeyValue name="All" value={params.length}><Button size="small" onClick={() => save('', params)}>Save</Button></KeyValue>
        {known && <KeyValue name="Changed from their defaults" value={params.filter(isChanged).length}><Button size="small" onClick={() => save('_changed', params.filter(isChanged))}>Save</Button></KeyValue>}
        <KeyValue name="For another vehicle" tip="Without the calibrations and what else is this vehicle’s own, but for what is ticked" value={shared.length}><Button size="small" disabled={!shared.length} onClick={() => save('_minimal', shared)}>Save</Button></KeyValue>
      </Card>
      <Card title="For another vehicle, also">
        {known && <Checkbox checked={onlyChanged} onChange={setOnlyChanged}>Only those changed from their defaults</Checkbox>}
        {parts.map((part) => (
          <div key={part} className="col g4">
            <span className="t3 s12">{part}</span>
            <div className="fx g10 wrap">{PARAM_GROUPS.filter((g) => g.part === part).map((g) => <Checkbox key={g.id} checked={also.has(g.id)} disabled={count(g) === 0} onChange={(on) => setAlso(new Set(on ? [...also, g.id] : [...also].filter((x) => x !== g.id)))}>{g.label}</Checkbox>)}</div>
          </div>
        ))}
      </Card>
      <Card title="Changed in this log">
        {!changes.length && <span className="t3">None</span>}
        {changes.map((p) => <KeyValue key={p.name} name={p.name} tip={p.changes.map((c) => `${sinceText(c.timeMs / 1000, true)}: ${formatParam(c.value)}`).join('\n')} value={p.changes.map((c) => formatParam(c.value)).join(' → ')} />)}
      </Card>
    </Cards>
  )
}

function LogParts({ report, path }: { report: Report; path: string }) {
  const total = report.sizes.reduce((n, s) => n + s.bytes, 0), share = (b: number) => (100 * b) / Math.max(1, total)
  const make = async (title: string, to: LogFormatName) => {
    const made = await working(title, (w) => services.call('logs.convert', { paths: [path], to }, w))
    if (!made) return
    const failed = made.failed[0]
    toast(failed ? { tone: 'error', title, text: failed.error } : { tone: 'success', title: made.files.length > 4 ? `Made ${made.files.length} files` : `Made ${made.files.map(fileName).join(', ')}` })
  }
  const row = (name: ReactNode, value: string, title: string, to: LogFormatName) => <KeyValue name={name} value={value}><Button size="small" onClick={() => void make(title, to)}>Save</Button></KeyValue>
  return (
    <Cards>
      <Card title="In the log" end={<span className="t3 s12">Saved beside it</span>}>
        {report.plans ? row('Missions, fences and rally points', '', 'Save Missions', 'waypoints') : <span className="t3">No missions</span>}
        {report.files.length > 0 ? row('Files', String(report.files.length), 'Save Files', 'files') : <span className="t3">No files</span>}
        {report.files.map((f) => <KeyValue key={f.name} indent name={f.name} value={f.size < 1024 ? `${f.size} bytes` : sizeText(f.size)} />)}
      </Card>
      <Card title="Messages" end={<span className="t3 s12">{sizeText(total)}</span>}>
        <Table dense label="Messages" columns="minmax(60px,1fr) 90px 80px 60px" heads={['Type', 'Count', 'Size', 'Share']}>
          {report.sizes.map((s) => <Tr key={s.type} cells={[s.type, <span key="c" className="n">{s.count.toLocaleString()}</span>, <span key="s" className="n">{sizeText(s.bytes)}</span>, <span key="p" className="n">{share(s.bytes).toFixed(1)}%</span>]} />)}
        </Table>
      </Card>
    </Cards>
  )
}
