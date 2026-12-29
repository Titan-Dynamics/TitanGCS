import { useEffect, useRef, useState } from 'react'
import type { Endpoint, MirrorState } from '@tgcs/core/api/outputs.ts'
import { Button, Card, Checkbox, Dot, Field, IconButton, KeyValue, NumberField, Select, showError } from '../../components/index.ts'
import { AllowPort } from '../../connection/AllowPort.tsx'
import { portName } from '../../connection/format.ts'
import { useSerialPorts } from '../../connection/ports.ts'
import { inBrowser } from '../../stores/browser.ts'
import { useHostState } from '../../stores/follow.ts'
import { link, useSelectedKey, useSetting } from '../../stores/index.ts'
import { serialBauds } from './parts.tsx'

const kb = (n: number) => `${(n / 1024).toFixed(1)} kB`
type Type = 'TCP' | 'UDP' | 'Serial'
const types: readonly Type[] = inBrowser ? ['Serial'] : ['TCP', 'UDP', 'Serial']
const NONE: MirrorState = { links: [], log: [] }
/** Copies the vehicle's connection to other programs. TP Controls/SerialOutputPass.cs. */
export default function Mirror() {
  const state = useHostState(() => link.call('mirror.state', {}), (take) => link.on('mirror', take), NONE)
  const vehicle = useSelectedKey() !== undefined
  const ports = useSerialPorts().ports
  const [type, setType] = useState<Type>(types[0]!)
  const [inbound, setInbound] = useState(false)
  const [host, setHost] = useState('127.0.0.1')
  const [port, setPort] = useState(14550)
  const [path, setPath] = useSetting('SerialOutputPass_port', '')
  const [baud, setBaud] = useSetting('SerialOutputPass_baud', 115200)
  const [write, setWrite] = useState(false)
  const [busy, setBusy] = useState(false)
  const serial = type === 'Serial'
  const to: Endpoint | undefined = serial ? (path ? { kind: 'serial', path, baud } : undefined)
    : inbound ? { kind: type === 'TCP' ? 'tcplisten' : 'udp', port } : host.trim() ? { kind: type === 'TCP' ? 'tcp' : 'udpcl', host: host.trim(), port } : undefined
  const add = () => {
    if (!to) return
    setBusy(true)
    link.call('mirror.add', { to, write }).catch((e: unknown) => showError('MAVLink Mirror', e)).finally(() => { setBusy(false) })
  }
  const n = state.links.length
  return (
    <div className="col g8">
      <Card title="Add a link">
        <KeyValue name="Type"><Select onCard label="Type" width={230} value={type} options={types.map((v) => ({ value: v, label: v }))} onChange={setType} /></KeyValue>
        {serial ? <>
          <KeyValue name="Serial port" hint={ports.length ? undefined : 'No serial port found'}><Select onCard label="Serial port" width={230} value={path || undefined} placeholder="Choose one" options={ports.map((p) => ({ value: p.path, label: portName(p) }))} onChange={setPath} /></KeyValue>
          {inBrowser && <KeyValue name=""><AllowPort /></KeyValue>}
          <KeyValue name="Baud rate"><Select onCard label="Baud rate" width={230} value={baud} options={serialBauds.map((b) => ({ value: b, label: String(b) }))} onChange={setBaud} /></KeyValue>
        </> : <>
          <KeyValue name="Direction"><Select onCard label="Direction" width={230} value={inbound ? 'in' : 'out'} options={[{ value: 'out', label: type === 'UDP' ? 'Send to an address' : 'Connect to a server' }, { value: 'in', label: type === 'UDP' ? 'Listen on a port' : 'Listen for connections' }]} onChange={(v) => setInbound(v === 'in')} /></KeyValue>
          {!inbound && <KeyValue name="Host"><Field onCard aria-label="Host" width={230} value={host} onChange={setHost} /></KeyValue>}
          <KeyValue name={inbound ? 'Port of this computer' : 'Port'}><NumberField onCard aria-label="Port" width={230} value={port} onChange={setPort} min={1} max={65535} decimals={0} /></KeyValue>
        </>}
        <div className="fx g8">
          <span className="grow"><Checkbox checked={write} onChange={setWrite}>Can control the vehicle</Checkbox></span>
          <Button variant="primary" disabled={!vehicle || !to} busy={busy} tip={vehicle ? undefined : 'Connect a vehicle first'} onClick={add}>Add</Button>
        </div>
      </Card>
      <Card title="Links">
        {n === 0 ? <p className="s12 t3">No links yet</p> : (
          <div className="oscroll">
            <table className="otab s12"><thead><tr><th>Type</th><th>Direction</th><th>Address</th><th>Status</th><th>Control</th><th>Sent</th><th>Received</th><th><span className="sr">Stop</span></th></tr></thead>
              <tbody>{state.links.map((l) => (
                <tr key={l.id}><td>{l.type}</td><td>{l.direction === 'Inbound' ? 'Listen' : l.direction === 'Outbound' ? (l.type === 'UDP' ? 'Send' : 'Connect') : '–'}</td><td>{l.address}</td><td><Dot {...(l.tone !== 'off' && { tone: l.tone })} /> {l.status}</td><td>{l.write ? 'Yes' : 'No'}</td><td className="n">{kb(l.bytesOut)}</td><td className="n">{kb(l.bytesIn)}</td>
                  <td><IconButton icon="x" label={`Stop ${l.type} ${l.address}`} onClick={() => void link.call('mirror.remove', { id: l.id }).catch((e: unknown) => showError('MAVLink Mirror', e))} /></td></tr>
              ))}</tbody></table>
          </div>
        )}
      </Card>
      {state.log.length > 0 && <Card title="Log"><Log lines={state.log} /></Card>}
    </div>
  )
}

/** What happened to the links, the newest at the bottom, as the Cursor on Target window's feed: it follows that unless it was scrolled up. */
function Log({ lines }: { lines: readonly string[] }) {
  const box = useRef<HTMLPreElement>(null), atEnd = useRef(true)
  useEffect(() => { if (atEnd.current && box.current) box.current.scrollTop = box.current.scrollHeight }, [lines])
  return (
    <pre ref={box} className="ofeed sel-text" aria-label="Log" role="log" tabIndex={0}
      onScroll={(e) => { const el = e.currentTarget; atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8 }}>{lines.join('\n')}</pre>
  )
}
