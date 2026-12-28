import './status.css'
import { useEffect, useReducer, type ReactNode } from 'react'
import type { LinkInfo } from '@tgcs/core/api/link.ts'
import { Card, Checkbox, EmptyState, showError } from '../components/index.ts'
import { useLinkList, useSelectedVehicle, useSetting } from '../stores/index.ts'
import { valueSteps } from '../fly/inspector/series-analysis.ts'
import { PlotKey, TimePlot, type PlotSeries } from '../plots/index.ts'
import { longestGap, protocolOf, setProtocol, type Protocol } from './host.ts'
import { byteCount, SHOWN, shownSeconds } from './link-stats.ts'
import { counterOf, PERSIST, watchLinks } from './link-track.ts'
import { showWindow } from './WindowHost.tsx'

export const showLinkStats = (): void => showWindow('linkstats')
/** TP ConnectionStats.cs: what was received in the theme's accent, and what was sent in its text's color; the readings as their lines. */
const lines: PlotSeries[] = [{ label: 'Download', color: '--cy', width: 2 }, { label: 'Upload', color: '--t1', width: 2 }]
const NONE = '–'

/** A reading with its name before it. */
const Cell = ({ name, children }: { name: string; children: ReactNode }) => <div className="cell"><span className="k">{name}</span><span className="v">{children}</span></div>
/** .NET's "0.##" */
const plain = (v: number): string => String(Number(v.toFixed(2)))
/** What TP's graphs say of each line after its name, of the points in view. ZedGraph Line.cs */
export function inView(values: readonly number[]): string {
  if (!values.length) return ''
  return ` (Min: ${plain(Math.min(...values))} Max: ${plain(Math.max(...values))} Mean: ${plain(values.reduce((sum, v) => sum + v, 0) / values.length)})`
}

/** What goes over the selected vehicle's link. TP ConnectionStats.cs. */
export default function LinkStats() {
  const vehicle = useSelectedVehicle()
  const links = useLinkList()
  const link = links.find((l) => l.id === vehicle?.linkId) ?? links[0]
  if (!link) return <EmptyState icon="plug" title="Not connected" />
  return <Stats key={link.id} link={link} />
}

/**
 * TP BuildPage: Download and Upload as cards side by side, 3 to 2, each reading in a row with a line under it, over the graph.
 * It fills what it is in, the window or FLY's tab: the graph, always under the two, has what is left of the height.
 */
function Stats({ link }: { link: LinkInfo }) {
  // counted for every view of it, and with Persist data while there is none (link-track.ts)
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  useEffect(() => watchLinks(redraw), [])
  const counter = counterOf(link.id)
  const [persist, setPersist] = useSetting(PERSIST, false)
  // the seconds in view move on as TP's do; one opened on counts that are older shows their last
  const end = shownSeconds(counter.graph.t.at(-1) ?? 0, SHOWN)[1]

  const s = counter.stats
  const protocol = protocolOf(link)
  const change = (c: Partial<Protocol>) => void setProtocol(link, c).catch((e: unknown) => showError('Link Stats', e))
  const { t, in: rx, out: tx } = counter.graph
  const from = Math.max(0, end - SHOWN)
  const shown = [rx, tx].map((list) => list.filter((_, i) => t[i]! >= from))
  const top = Math.max(100, ...shown.flat()) * 1.1
  const rate = (v: number | undefined) => (v === undefined ? NONE : byteCount(v))
  return (
    <div className="link-stats-box">
    <div className="col status-page link-stats">
      <div className="pair">
        <Card title="Download" className="down">
          <div className="line"><Cell name="Bytes">{byteCount(s.received)}</Cell><Cell name="Bytes/s">{rate(s.inPerSecond)}</Cell></div>
          <div className="line"><Cell name="Packets">{s.packets}</Cell><Cell name="Packets/s">{s.packetsPerSecond?.toFixed(0) ?? NONE}</Cell></div>
          <div className="line"><Cell name="Pkts Lost">{s.lost}</Cell><Cell name="Quality">{s.quality === undefined ? NONE : `${(s.quality * 100).toFixed(0).padStart(2, '0')}%`}</Cell></div>
          <div className="line"><Cell name="Max time between packets (ms)">{longestGap(link).toFixed(0)}</Cell></div>
        </Card>
        <Card title="Upload">
          <div className="line"><Cell name="Total Bytes">{byteCount(s.sent)}</Cell></div>
          <div className="line"><Cell name="Bytes/s">{rate(s.outPerSecond)}</Cell></div>
          <div className="line"><Cell name="MAVLink 2"><Checkbox label="MAVLink 2" checked={protocol.mavlink2} onChange={(mavlink2) => change({ mavlink2 })} /></Cell></div>
          <div className="line"><Cell name="Signing"><Checkbox label="Signing" checked={protocol.signing} onChange={(signing) => change({ signing })} /></Cell></div>
        </Card>
      </div>
      <Card className="graph">
        {/* no titles: its legend says what it is, one line under the other */}
        <div className="over">
          <div className="legend">{lines.map((l, i) => <span key={l.label} className="fx g6"><PlotKey color={l.color} />{l.label}{inView(shown[i]!)}</span>)}</div>
          {/* ours: beside the legend, which takes none of the graph's height */}
          <Checkbox checked={persist} onChange={setPersist} tip="Keep counting while Link Stats is closed">Persist data</Checkbox>
        </div>
        <div className="room">
          <TimePlot still ground label="Bytes a second, Download and Upload" series={lines} data={[[...t], [...rx], [...tx]]} all={[from, Math.max(SHOWN, end)]} left={[0, top]} ySteps={valueSteps}
            xText={(x) => `${x.toFixed(0)} s`} yText={(y) => y.toFixed(0)} />
        </div>
      </Card>
    </div>
    </div>
  )
}
