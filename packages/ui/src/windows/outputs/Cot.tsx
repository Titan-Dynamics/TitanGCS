import { useEffect, useRef, useState } from 'react'
import { readEvent } from '@tgcs/core/outputs/cot-objects.ts'
import type { CotRow } from '@tgcs/core/outputs/cot.ts'
import { Card, Field, KeyValue, Select, SettingCheck, SettingNumber, SettingText, Switch } from '../../components/index.ts'
import { AllowPort } from '../../connection/AllowPort.tsx'
import { portName } from '../../connection/format.ts'
import { useSerialPorts } from '../../connection/ports.ts'
import { inBrowser } from '../../stores/browser.ts'
import { link, readSetting, useSetting, useSettingsFrom, useVehicleList } from '../../stores/index.ts'
import { cotModes, cotSettingsOf, cotTarget, NO_HOST, readRows } from './cot-settings.ts'
import { COT_SHARE } from './cot-share.ts'
import { serialBauds, useOutput } from './parts.tsx'
import { NOT_SHARED, setSharesWithTak, sharesWithTak } from '../../plugins/share.ts'
import { isOn, usePlugins } from '../../plugins/store.ts'

/** Cursor on Target. TP Controls/SerialOutputCoT.cs. Changes count while it runs. */
export default function Cot() {
  const state = useOutput('cot'), ports = useSerialPorts().ports
  const settings = useSettingsFrom('CoT')
  const [share, setShare] = useSetting(COT_SHARE, true)
  const [saved, setMode] = useSetting('CoT_mode', 'TakMulticast')
  const mode = inBrowser && cotModes.some((m) => m.value === saved) ? '' : saved
  const [adapters, setAdapters] = useState<{ name: string; address: string }[]>([])
  useEffect(() => { void link.call('output.adapters', {}).then(setAdapters, () => {}) }, [])
  useEffect(() => { if (state.running) void link.call('output.set', { id: 'cot', settings: cotSettingsOf(readSetting) }) }, [settings, state.running])
  const to = mode ? cotTarget(readSetting) : 'Choose a serial port.', off = state.running
  const serial = !cotModes.some((m) => m.value === mode)
  const options = [...(inBrowser ? [] : cotModes), ...ports.map((p) => ({ value: p.path, label: portName(p) })), ...(serial && mode && !ports.some((p) => p.path === mode) ? [{ value: mode, label: `${mode} (not there)` }] : [])]
  return (
    <div className="col g8">
      {/* the switch of Connection's Share CoT to TAK: cot-share.ts starts and stops the output by it */}
      <div className="obar">
        <Switch checked={share} onChange={setShare} label="Share CoT to TAK" disabled={!share && typeof to === 'string'} /><span className="bb">Share CoT to TAK</span>
      </div>
      <Card title="Connection">
        <KeyValue name="Send over"><Select onCard label="Send over" width={230} value={mode || undefined} placeholder="Choose one" options={options as { value: string; label: string }[]} onChange={setMode} disabled={off} /></KeyValue>
        {inBrowser && !off && <KeyValue name=""><AllowPort /></KeyValue>}
        {mode === 'TakMulticast' && <>
          <SettingText name="Group" setting="CoT_mcast_group" first="239.2.3.1" onCard disabled={off} /><SettingNumber name="Port" setting="CoT_mcast_port" first={6969} onCard width={230} min={1} max={65535} decimals={0} disabled={off} />
          <Pick name="Adapter" setting="CoT_mcast_adapter" off={off} first="*" options={[{ value: '*', label: 'All adapters' }, ...adapters.map((a) => ({ value: a.address, label: `${a.name}, ${a.address}` }))]} />
        </>}
        {mode === 'UdpClient' && <><SettingText name="Host" setting="CoT_udp_host" onCard disabled={off} /><SettingNumber name="Port" setting="CoT_udp_port" first={4242} onCard width={230} min={1} max={65535} decimals={0} disabled={off} /></>}
        {mode === 'TcpClient' && <><SettingText name="Host" setting="CoT_tcp_host" onCard disabled={off} /><SettingNumber name="Port" setting="CoT_tcp_port" first={8087} onCard width={230} min={1} max={65535} decimals={0} disabled={off} /></>}
        {mode === 'TcpHost' && <><SettingNumber name="Port" setting="CoT_tcphost_port" first={14551} onCard width={230} min={1} max={65535} decimals={0} disabled={off} /><KeyValue name="Listen on"><SettingCheck setting="CoT_tcphost_local" disabled={off}>This PC only</SettingCheck></KeyValue></>}
        {serial && mode && <Baud off={off} />}
        {typeof to === 'string' && to !== NO_HOST && <p className="s12 yl" role="status">{to}</p>}
      </Card>
      <Card title="Vehicle tracks">
        {/* empty: each vehicle by its kind (core cotTypeOf) */}
        <SettingText name="CoT type" setting="CoT_type" first="" placeholder="Automatic" onCard />
        <SettingNumber name="Update every" setting="CoT_updateRate" first={1} onCard width={230} unit="s" min={1} max={3600} decimals={0} />
      </Card>
      <Card title="What is shared">
        <Vehicles />
        <Plugins />
      </Card>
      {state.running && <Card title="Sent"><Feed last={state.last} /></Card>}
    </div>
  )
}
/** These two show a saved value the options lack as it is, not as the first, since the output uses it. */
function Pick({ name, setting, off, options, first = '' }: { name: string; setting: string; off: boolean; options: { value: string; label: string }[]; first?: string }) {
  const [saved, set] = useSetting(setting, first), value = saved || first
  return <KeyValue name={name}><Select onCard label={name} width={230} value={value} options={options} onChange={set} disabled={off} /></KeyValue>
}
function Baud({ off }: { off: boolean }) {
  const [value, set] = useSetting('CoT_baud', 57600)
  return <KeyValue name="Baud"><Select onCard label="Baud" width={230} value={value} options={serialBauds.map((b) => ({ value: b, label: String(b) }))} onChange={set} disabled={off} /></KeyValue>
}

/** What each vehicle is called in TAK. There is a row for each that is connected, and those of earlier ones stay. */
function Vehicles() {
  const [text, setText] = useSetting('CoTUID', '[]')
  const connected = useVehicleList().map((v) => String(v.sysid))
  const kept = readRows(text)
  const rows: CotRow[] = [...kept, ...[...new Set(connected)].filter((id) => !kept.some((r) => r.sysid === id)).map((sysid) => ({ sysid, uid: '' }))].sort((a, b) => Number(a.sysid) - Number(b.sysid))
  const change = (sysid: string, c: Partial<CotRow>) => setText(JSON.stringify(rows.map((r) => (r.sysid === sysid ? { ...r, ...c } : r)).filter((r) => r.uid || r.callsign)))
  const cell = (r: CotRow, key: 'uid' | 'callsign', label: string, hint: string) =>
    <td><Field onCard small aria-label={`${label} of vehicle ${r.sysid}`} value={r[key] ?? ''} placeholder={hint} onChange={(v) => change(r.sysid, { [key]: v })} /></td>
  return (
    <>
      <span className="cap">Vehicles</span>
      {rows.length === 0 ? <p className="s12 t3">Each vehicle that connects has a row here, for its name in TAK.</p> : (
        <div className="oscroll">
          <table className="otab s12"><thead><tr><th>System ID</th><th>Callsign</th><th>UID</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.sysid}><td className="n">{r.sysid}</td>{cell(r, 'callsign', 'Callsign', `UAS ${r.sysid}`)}{cell(r, 'uid', 'UID', `NOsysid${r.sysid}`)}</tr>
            ))}</tbody></table>
        </div>
      )}
    </>
  )
}

/** The plugins that may share with TAK, each with its switch: one that is off keeps its objects on the app's own maps. */
function Plugins() {
  const plugins = usePlugins((p) => p.plugins).filter((p) => p.manifest.permissions.includes('tak') && isOn(p))
  useSetting(NOT_SHARED, '')
  return (
    <>
      <span className="cap" style={{ marginTop: 8 }}>Plugins</span>
      {plugins.length === 0 ? <p className="s12 t3">No plugin that is enabled can share with TAK.</p> : plugins.map((p) => (
          <div key={p.id} className="fx g8" style={{ minHeight: 30 }}>
            <Switch checked={sharesWithTak(p.id)} onChange={(on) => setSharesWithTak(p.id, on)} label={`Share ${p.manifest.name} with TAK`} />
            <span className="bb el">{p.manifest.name}</span>
          </div>
      ))}
    </>
  )
}

/** One event as a line: when, who, what kind, where, and how it moves. */
export function feedLine(xml: string, at: Date): string | undefined {
  const c = readEvent(xml, 0)
  if (!c) return undefined
  const time = at.toTimeString().slice(0, 8), col = (text: string, width: number) => text.padEnd(width)
  if ('remove' in c) return `${time}  ${col('removed', 12)} ${c.remove}`
  const o = c.object, shape = o.radius !== undefined ? `circle ${Math.round(o.radius)} m` : o.polygon ? `area, ${o.polygon.length} points` : o.line ? `line, ${o.line.length} points` : ''
  return [`${time}  ${col(o.name ?? o.uid, 12)} ${col(o.type, 12)} ${o.lat.toFixed(6)}, ${o.lng.toFixed(6)}`, o.hae !== undefined && `${Math.round(o.hae)} m`,
    o.course !== undefined && `${String(Math.round(o.course)).padStart(3, '0')}°`, o.speed !== undefined && `${o.speed.toFixed(1)} m/s`, shape].filter(Boolean).join('  ')
}
const FEED = 300
/** What goes out, a line for each event as it is sent, the newest below: it stays at the end unless it was scrolled up. */
function Feed({ last }: { last: string | undefined }) {
  const [lines, setLines] = useState<string[]>([])
  const box = useRef<HTMLPreElement>(null), atEnd = useRef(true)
  useEffect(() => {
    if (!last) return
    const now = new Date(), fresh = last.split('</event>').flatMap((part) => (part.includes('<event') ? feedLine(`${part.slice(part.indexOf('<event'))}</event>`, now) ?? [] : []))
    if (fresh.length) setLines((l) => [...l, ...fresh].slice(-FEED))
  }, [last])
  useEffect(() => { if (atEnd.current && box.current) box.current.scrollTop = box.current.scrollHeight }, [lines])
  if (!lines.length) return <p className="s12 t3">Nothing has been sent yet</p>
  return (
    <pre ref={box} className="ofeed sel-text" aria-label="Sent" role="log" tabIndex={0}
      onScroll={(e) => { const el = e.currentTarget; atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8 }}>{lines.join('\n')}</pre>
  )
}
