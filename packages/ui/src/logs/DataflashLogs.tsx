/** The logs on the vehicle: listed, downloaded and erased, and the tools for logs on this computer. TP Controls/Logs/DataflashLogs.cs. */
import './dataflash.css'
import { useState } from 'react'
import type { VehicleLog } from '@tgcs/core/api/logs.ts'
import { Button, Checkbox, cx, Icon, LinkButton, MenuButton, ProgressBar, RefreshButton, showError, VirtualTable, type Column, type MenuEntry } from '../components/index.ts'
import { sizeText } from '../fly/tlogs/log-index.ts'
import { desktop, useField, useSelectedKey } from '../stores/index.ts'
import { can, inBrowser } from '../stores/browser.ts'
import { NoVehicle } from '../windows/NoVehicle.tsx'
import { showWindow } from '../windows/WindowHost.tsx'
import { downloadLogs, eraseLogs, listLogs, logDate, stopJob, tickLogs, useDataflash } from './vehicle-logs.ts'
import { analyzeLog, makeOf } from './run.ts'
import { openLog, reviewLog, showInFolder, viewLog } from './open.tsx'

const none: ReadonlySet<number> = new Set()
const tones = { info: 't2', done: 'gn', warning: 'yl', error: 'rd' }
const tools: MenuEntry[] = [
  { label: 'Log index', onSelect: () => showWindow('log-index') },
  { label: 'Review log [legacy]', onSelect: () => void reviewLog() },
  'divider',
  { label: 'Create kml + gpx', onSelect: () => void makeOf('Create kml + gpx', ['kmz', 'gpx'], ['bin', 'log']) },
  { label: 'First person KML', onSelect: () => void makeOf('First person KML', ['tour'], ['bin', 'log']) },
  { label: 'Convert .bin to .log', onSelect: () => void makeOf('Convert .bin to .log', ['log'], ['bin']) },
  { label: 'MATLAB file', onSelect: () => void makeOf('MATLAB file', ['mat'], ['bin', 'log']) },
  'divider',
  { label: 'Auto analysis', onSelect: () => void analyzeLog() },
  ...(can.folders ? [{ label: 'Geo reference images', onSelect: () => showWindow('geotag') }] : []),
  { label: 'Anonymize log file', onSelect: () => void makeOf('Anonymize log file', ['anonymous'], ['bin']) },
  'divider',
  { label: 'Hardware Report', onSelect: () => showWindow('hardware-report') },
  { label: 'MAGFit', onSelect: () => showWindow('magfit') },
  { label: 'Filter Review', onSelect: () => showWindow('filter-review') },
  { label: 'PID Review', onSelect: () => showWindow('pid-review') },
  { label: 'Filter Tool', onSelect: () => showWindow('filter-tool') },
]

export default function DataflashLogs() {
  const vehicle = useSelectedKey()
  const armed = useField('armed', false)
  const { lists, job, status, lastFile } = useDataflash()
  const [at, setAt] = useState<number>()
  const list = vehicle === undefined ? undefined : lists[vehicle]
  const logs = list?.logs ?? [], ticked = list?.ticked ?? none
  const idle = !job
  const tick = (l: VehicleLog) => vehicle !== undefined && tickLogs(vehicle, [l.id], !ticked.has(l.id))
  const stateOf = (l: VehicleLog) => {
    if (job?.kind === 'download' && job.vehicle === vehicle && job.log === l.id) return <span className="cy">{Math.floor(job.logPercent ?? 0)}%</span>
    const path = list?.saved.get(l.id)
    if (path) return <LinkButton className="gn" onClick={(e) => {
      e.stopPropagation()
      openLog(path)
    }}>Saved</LinkButton>
    return l.partial ? <span className="yl" data-tip="Some of it is here already: the download goes on from there">Started</span> : null
  }
  const columns: Column<VehicleLog>[] = [
    { id: 'tick', header: <Checkbox label="Tick every log" checked={logs.length > 0 && ticked.size === logs.length} disabled={!idle || logs.length === 0} onChange={(on) => vehicle !== undefined && tickLogs(vehicle, logs.map((l) => l.id), on)} />, width: 30, render: (l) => <Checkbox label={`Log ${l.id}`} checked={ticked.has(l.id)} disabled={!idle} onChange={() => tick(l)} /> },
    { id: 'id', header: 'Log', width: 48, render: (l) => <span className="n">{l.id}</span>, sort: (l) => l.id },
    { id: 'date', header: 'Date', width: 124, grow: true, render: (l) => <span className={cx('n s12', l.time === null && 't3')}>{logDate(l.time)}</span>, sort: (l) => l.time ?? undefined },
    { id: 'state', header: '', width: 60, align: 'right', render: stateOf },
    { id: 'size', header: 'Size', width: 70, align: 'right', render: (l) => <span className="n t2">{sizeText(l.size)}</span>, sort: (l) => l.size },
  ]
  const folder = () => {
    if (lastFile) return showInFolder(lastFile)
    desktop.call('shell.openDataFolder', { folder: 'logs' }).catch((e: unknown) => showError('Log folder', e))
  }
  const hint = vehicle === undefined ? '' : armed ? 'Disarm the vehicle to list its logs.' : list ? '' : 'Press Refresh to list the logs on the vehicle.'
  return (
    <div className="col grow g6 dfl">
      <div className="fx g6 wrap">
        <Button size="small" variant="primary" tip={inBrowser ? 'Open a log of this computer in the log browser' : 'Pick a log (.bin or .tlog) and open it in the UAV Log Viewer, in a window of its own'} onClick={() => void viewLog()}>Review log</Button>
        <Button size="small" tip="Open the folder the logs download to" onClick={folder}>Log folder</Button>
        <MenuButton className="btn sm" label="The log index, and converting, analyzing and geotagging with logs" entries={tools}>Tools<Icon name="down" size={12} /></MenuButton>
        <span className="grow" />
        <RefreshButton disabled={!idle || vehicle === undefined} tip="Get the list of logs on the vehicle" onClick={() => void listLogs()} />
      </div>
      {vehicle === undefined ? <div className="col grow"><NoVehicle /></div> : <>
        <div className="fx g6 wrap">
          <span className="b el grow">{logs.length ? `Logs on the vehicle (${logs.length})` : 'Logs on the vehicle'}</span>
          {job && job.kind !== 'list' ? <Button size="small" disabled={job.stopping} onClick={stopJob}>{job.kind === 'stream' ? 'Stop' : 'Cancel'}</Button> : <>
            <Button size="small" variant="primary" disabled={!idle || ticked.size === 0} tip="Download the logs ticked in the list" onClick={() => void downloadLogs(logs.filter((l) => ticked.has(l.id)))}>Download Selected</Button>
            <Button size="small" disabled={!idle || logs.length === 0} tip="Download every log on the vehicle" onClick={() => void downloadLogs(logs)}>Download All</Button>
          </>}
          <Button size="small" variant="danger-text" disabled={!idle} tip="Erase every log on the vehicle" onClick={() => void eraseLogs()}>Erase All Logs</Button>
        </div>
        <div className="col grow tb">
          <VirtualTable label="Logs on the vehicle" rows={logs} columns={columns} rowKey={(l) => l.id} rowHeight={32} selected={at} onSelect={(l) => {
            setAt(l.id)
            tick(l)
          }} onActivate={(l) => {
            const path = list?.saved.get(l.id)
            if (path) openLog(path)
          }} />
        </div>
      </>}
      {job && <ProgressBar value={job.percent} label={job.kind === 'stream' ? 'Streaming the log' : job.kind === 'list' ? 'Getting the list of logs' : 'Downloading'} />}
      {(status?.text ?? hint) && <div className={cx('s12', tones[status?.tone ?? 'info'])} role="status">{status?.text ?? hint}</div>}
    </div>
  )
}
