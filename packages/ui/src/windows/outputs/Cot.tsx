import { useEffect, useState } from 'react'
import type { CotRow } from '@tgcs/core/outputs/cot.ts'
import { Card, Checkbox, Field, KeyValue, Select, SettingCheck, SettingNumber, SettingText } from '../../components/index.ts'
import { AllowPort } from '../../connection/AllowPort.tsx'
import { portName } from '../../connection/format.ts'
import { useSerialPorts } from '../../connection/ports.ts'
import { inBrowser } from '../../stores/browser.ts'
import { link, readSetting, useSetting, useSettingsFrom, useVehicleList } from '../../stores/index.ts'
import { cotModes, cotSettingsOf, cotTarget, readRows } from './cot-settings.ts'
import { Last, OutputBar, serialBauds, useOutput } from './parts.tsx'

/** Cursor on Target. TP Controls/SerialOutputCoT.cs. Changes count while it runs. */
export default function Cot() {
  const state = useOutput('cot'), ports = useSerialPorts().ports
  const settings = useSettingsFrom('CoT')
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
      <Card title="Connection">
        <KeyValue name="Send over"><Select onCard label="Send over" width={230} value={mode || undefined} placeholder="Choose one" options={options as { value: string; label: string }[]} onChange={setMode} disabled={off} /></KeyValue>
        {inBrowser && !off && <KeyValue name=""><AllowPort /></KeyValue>}
        {mode === 'TakMulticast' && <>
          <SettingText name="Group" setting="CoT_mcast_group" first="239.2.3.1" onCard disabled={off} /><SettingNumber name="Port" setting="CoT_mcast_port" first={6969} onCard width={230} min={1} max={65535} decimals={0} disabled={off} />
          <Pick name="Adapter" setting="CoT_mcast_adapter" off={off} options={[{ value: '', label: 'The one the internet is on' }, ...adapters.map((a) => ({ value: a.address, label: `${a.name}, ${a.address}` })), { value: '*', label: 'All adapters' }]} />
        </>}
        {mode === 'UdpClient' && <><SettingText name="Host" setting="CoT_udp_host" onCard disabled={off} /><SettingNumber name="Port" setting="CoT_udp_port" first={4242} onCard width={230} min={1} max={65535} decimals={0} disabled={off} /></>}
        {mode === 'TcpClient' && <><SettingText name="Host" setting="CoT_tcp_host" onCard disabled={off} /><SettingNumber name="Port" setting="CoT_tcp_port" first={8087} onCard width={230} min={1} max={65535} decimals={0} disabled={off} /></>}
        {mode === 'TcpHost' && <><SettingNumber name="Port" setting="CoT_tcphost_port" first={14551} onCard width={230} min={1} max={65535} decimals={0} disabled={off} /><KeyValue name="Listen on"><SettingCheck setting="CoT_tcphost_local" disabled={off}>This PC only</SettingCheck></KeyValue></>}
        {serial && mode && <Baud off={off} />}
        {typeof to === 'string' && <p className="s12 yl" role="status">{to}</p>}
      </Card>
      <Card title="What is sent">
        <SettingText name="Type" setting="CoT_type" first="a-f-A-M-F-Q" onCard />
        <SettingNumber name="Every" setting="CoT_updateRate" first={10} onCard width={230} unit="s" min={1} max={3600} decimals={0} />
        <div className="fx g20"><SettingCheck setting="CoT_CB_advancedMode" first>Additional details</SettingCheck><SettingCheck setting="CoT_chk_indent" first>Indented</SettingCheck></div>
      </Card>
      <Vehicles />
      {state.running && <Card title="Last sent"><Last text={state.last} /></Card>}
      <OutputBar state={state} title="Cursor on Target" make={() => (typeof to === 'string' ? undefined : { id: 'cot', to, settings: cotSettingsOf(readSetting) })} />
    </div>
  )
}
/** These two show a saved value the options lack as it is, not as the first, since the output uses it. */
function Pick({ name, setting, off, options }: { name: string; setting: string; off: boolean; options: { value: string; label: string }[] }) {
  const [value, set] = useSetting(setting, '')
  return <KeyValue name={name}><Select onCard label={name} width={230} value={value} options={options} onChange={set} disabled={off} /></KeyValue>
}
function Baud({ off }: { off: boolean }) {
  const [value, set] = useSetting('CoT_baud', 57600)
  return <KeyValue name="Baud"><Select onCard label="Baud" width={230} value={value} options={serialBauds.map((b) => ({ value: b, label: String(b) }))} onChange={set} disabled={off} /></KeyValue>
}

/** What each vehicle is called in TAK. There is a row for each that is connected, and those of earlier ones stay. */
function Vehicles() {
  const [text, setText] = useSetting('CoTUID', '[]')
  const [details] = useSetting('CoT_CB_advancedMode', true)
  const connected = useVehicleList().map((v) => String(v.sysid))
  const kept = readRows(text)
  const rows: CotRow[] = [...kept, ...[...new Set(connected)].filter((id) => !kept.some((r) => r.sysid === id)).map((sysid) => ({ sysid, uid: '' }))].sort((a, b) => Number(a.sysid) - Number(b.sysid))
  const change = (sysid: string, c: Partial<CotRow>) => setText(JSON.stringify(rows.map((r) => (r.sysid === sysid ? { ...r, ...c } : r)).filter((r) => r.uid || r.takv || r.callsign || r.endpoint || r.vmf)))
  const cell = (r: CotRow, key: 'uid' | 'callsign' | 'endpoint' | 'vmf', label: string, hint = '') =>
    <td><Field onCard small aria-label={`${label} of vehicle ${r.sysid}`} value={r[key] ?? ''} placeholder={hint} onChange={(v) => change(r.sysid, { [key]: v })} /></td>
  return (
    <Card title="Vehicles">
      {rows.length === 0 ? <p className="s12 t3">Each vehicle that connects has a row here, for its name in TAK.</p> : (
        <div className="oscroll">
          <table className="otab s12"><thead><tr><th>System ID</th><th>UID</th>{details && <><th>TAKV</th><th>Callsign</th><th>Endpoint IP</th><th>VMF</th></>}</tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.sysid}><td className="n">{r.sysid}</td>{cell(r, 'uid', 'UID', `NOsysid${r.sysid}`)}
                {details && <><td><Checkbox checked={r.takv ?? false} aria-label={`TAKV of vehicle ${r.sysid}`} onChange={(v) => change(r.sysid, { takv: v })} /></td>{cell(r, 'callsign', 'Callsign')}{cell(r, 'endpoint', 'Endpoint IP')}{cell(r, 'vmf', 'VMF')}</>}</tr>
            ))}</tbody></table>
        </div>
      )}
    </Card>
  )
}
