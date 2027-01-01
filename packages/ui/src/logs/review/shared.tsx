/** What the windows that look into a log have in common: picking it, the overview of its flight, and what is worked out of it. */
import '../analysis.css'
import './review.css'
import { useEffect, useEffectEvent, useMemo, useState, type ReactNode } from 'react'
import type { Progress } from '@tgcs/core/api/link.ts'
import type { LogSeriesItem, OpenLogInfo } from '@tgcs/core/api/services-logs.ts'
import { Button, EmptyState, ProgressBar } from '../../components/index.ts'
import { joinColumns, PlotLegend, plotColor, secondTicks, TimePlot, type Column, type Range } from '../../plots/index.ts'
import { services } from '../../stores/index.ts'
import { sinceText } from '../model.ts'
import { chooseLog, fileName } from '../open.tsx'
import { useOpenLog, type Opening } from '../use-log.ts'

/** The log the last of them had: the next one opens with it. */
let last: string | undefined
export interface Review { path: string | undefined; opening: Opening; info: OpenLogInfo | undefined; open: () => void }
export function useReview(): Review {
  const [path, setPath] = useState(last)
  const opening = useOpenLog(path)
  const open = async () => {
    const next = await chooseLog('Open Log')
    if (next) setPath(last = next)
  }
  return { path, opening, info: opening.state === 'open' ? opening.info : undefined, open: () => void open() }
}

export interface Worked<T> { value?: T; /** percent, -1 when it isn't known */ busy?: number; error?: string }
/** What is worked out for `key`, and again as it changes. What there was stays until the next has come, unless `part` changes: it is of something else then. */
export function useWorked<T>(part: string | undefined, key: string, work: (o: { signal: AbortSignal; onProgress: (p: Progress) => void }) => Promise<T>): Worked<T> {
  const [now, setNow] = useState<Worked<T> & { part?: string }>({})
  const start = useEffectEvent(work)
  useEffect(() => {
    if (part === undefined) return setNow({})
    const stop = new AbortController()
    setNow((was) => ({ ...(was.part === part && was.value !== undefined ? { value: was.value } : {}), part, busy: -1 }))
    // dragging a graph changes what is in view many times a second
    const timer = setTimeout(() => {
      start({ signal: stop.signal, onProgress: (p) => { if (!stop.signal.aborted) setNow((was) => ({ ...was, busy: p.percent })) } }).then(
        (value) => { if (!stop.signal.aborted) setNow({ part, value }) },
        (e: unknown) => { if (!stop.signal.aborted) setNow({ part, error: e instanceof Error ? e.message : String(e) }) },
      )
    }, 120)
    return () => {
      clearTimeout(timer)
      stop.abort()
    }
  }, [part, key])
  return now.part === part ? now : {}
}

/** The window of one: its log and `tools` on top, and what it says while there is nothing to see. */
export function ReviewShell({ review, hint, missing, busy, tools, children }: { review: Review; /** what to open */ hint: string; /** why there is nothing in this log */ missing?: string | undefined; busy?: number | undefined; tools?: ReactNode; children: ReactNode }) {
  const { path, opening, info, open } = review, failed = opening.state === 'failed', waits = opening.state === 'opening' ? opening.percent : busy
  return (
    <div className="col g8 la">
      <div className="fx g10 wrap">
        <Button size="small" variant="primary" tip={hint} onClick={open}>Open Log</Button>
        {tools}
        <span className="grow" />
        {waits !== undefined && <div className="lt-busy"><ProgressBar value={waits} label="Reading the log" /></div>}
        <span className="t2 s12 el">{path && fileName(path)}</span>
      </div>
      {info && !missing ? children : (
        <div className="grow lb none"><EmptyState icon={missing || failed ? 'warn' : 'folder'} title={missing ? 'Nothing to work with' : failed ? 'The log could not be read' : path ? 'Reading the log' : 'No log is open'}>
          {failed ? opening.error : missing ?? hint}
        </EmptyState></div>
      )}
    </div>
  )
}

/** Lines of a log for what is in view, as columns of one plot. Times in s. */
export function useLines(info: OpenLogInfo | undefined, items: readonly LogSeriesItem[], view?: Range): Column[] {
  const key = JSON.stringify([items, view]), none = !items.length
  const { value } = useWorked(info && !none ? info.id : undefined, key, async ({ signal }) => (await services.call('logs.series', { id: info!.id, items: [...items], ...inMs(view), width: 1200 }, { signal })).series)
  return useMemo(() => joinColumns((none ? [] : value ?? []).map((s) => ({ x: Array.from(s.x, (t) => t / 1000), y: Array.from(s.y, (v) => (Number.isFinite(v) ? v : null)) }))), [value, none])
}
export const inMs = (view: Range | undefined): { from?: number; to?: number } => (view ? { from: view[0] * 1000, to: view[1] * 1000 } : {})
/** The first of the fields a log has; they are written as "ATT.Roll". */
const firstOf = (info: OpenLogInfo, ...fields: string[]): LogSeriesItem | undefined => {
  for (const f of fields) {
    const [type = '', field = ''] = f.split('.'), t = info.types.find((t) => t.name === type)
    if (t && t.count > 0 && t.fields.some((x) => x.name === field)) return { type: t.instances.length ? `${type}[${t.instances[0]}]` : type, field }
  }
  return undefined
}
const FLIGHT = [
  { label: 'Roll', axis: 'left', fields: ['ATT.Roll'] }, { label: 'Pitch', axis: 'left', fields: ['ATT.Pitch'] },
  { label: 'Throttle %', axis: 'right', fields: ['RATE.AOut', 'CTUN.ThO'], share: ['RATE.AOut'] }, { label: 'Altitude m', axis: 'right', fields: ['POS.RelHomeAlt', 'CTUN.Alt', 'BARO.Alt'] },
] as const
/** an axis of the time since the vehicle started */
export const SINCE = { xText: sinceText, xTicks: secondTicks }
/** The whole flight, to pick the part that is looked at: a drag picks it, a double press takes all of it again. */
export function Overview({ info, all, view, onView }: { info: OpenLogInfo; all: Range; view: Range | undefined; onView: (view: Range | undefined) => void }) {
  const lines = useMemo(() => FLIGHT.flatMap((f, i) => {
    const item = firstOf(info, ...f.fields)
    // a copter logs its throttle from 0 to 1, and a plane in percent
    const share = item && 'field' in item && (item.field === 'AOut' || (item.field === 'ThO' && /copter|heli/i.test(info.vehicle)))
    return item ? [{ label: f.label, axis: f.axis, color: plotColor(i), item: share ? { ...item, modifier: 'x100' } : item }] : []
  }), [info])
  const data = useLines(info, useMemo(() => lines.map((l) => l.item), [lines]))
  if (!lines.length) return null
  return (
    <section className="col g4 la-graph lt-flight" aria-label="Flight">
      <div className="fx g10"><span className="b s12">Flight</span><PlotLegend items={lines} /></div>
      <TimePlot label="Flight" series={data.length > 1 ? lines.map((l) => ({ ...l, width: 1.5 })) : []} data={data} all={all} view={undefined} onView={onView} {...SINCE} yRoom={YROOM} yText={(y) => String(Math.round(y))}
        bands={view ? [{ from: view[0], to: view[1], color: '--cy' }] : []} />
    </section>
  )
}
/** px for the values at the left of every graph, so that those under each other line up */
export const YROOM = 48
