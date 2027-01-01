import { useEffect, useState } from 'react'
import { MAV_ODID_DESC_TYPE, MAV_ODID_ID_TYPE, MAV_ODID_OPERATOR_ID_TYPE, MAV_ODID_UA_TYPE } from '@tgcs/core/mavlink/generated/enums.ts'
import { enumWords } from '@tgcs/core/mavlink/names.ts'
import type { RemoteIdState } from '@tgcs/core/api/remoteid.ts'
import { Button, Card, confirm, Dot, KeyValue, SettingSelect, SettingText, showError } from '../../components/index.ts'
import { useHostState } from '../../stores/follow.ts'
import { can } from '../../stores/browser.ts'
import { link, useSettingsFrom } from '../../stores/index.ts'
import { GpsText } from './GpsText.tsx'
import { identityOf } from './remoteid-identity.ts'
import { Bar, EndpointRows, endpointOf } from './parts.tsx'

const title = 'Remote ID', gpsKeys = 'moving_gps'
const kept = new Set(['CAA', 'UTM', 'ID'])
const choices = (of: Record<string, number>) => Object.entries(of).map(([name, value]) => ({ value, label: enumWords(name, { case: 'sentence', keep: kept }) }))
const idTypes = choices(MAV_ODID_ID_TYPE), uaTypes = choices(MAV_ODID_UA_TYPE), operatorTypes = choices(MAV_ODID_OPERATOR_ID_TYPE), selfTypes = choices(MAV_ODID_DESC_TYPE)

/** Who flies and from where, for the vehicle's Remote ID transmitter. TP Plugins/OpenDroneID2. It tells a transmitter that was heard, and nobody else. */
export default function RemoteId() {
  const state = useHostState<RemoteIdState | undefined>(() => link.call('remoteid.state', {}), (take) => link.on('remoteid', take), undefined)
  const [lines, setLines] = useState<{ time: number; text: string; used: boolean }[]>()
  const [busy, setBusy] = useState(false)
  const viewing = lines !== undefined
  useEffect(() => {
    if (!viewing) return
    const timer = setInterval(() => void link.call('remoteid.lines', {}).then(setLines, () => {}), 500)
    return () => { clearInterval(timer) }
  }, [viewing])
  useSettingsFrom(gpsKeys)
  const from = endpointOf(gpsKeys, 9600), connected = state?.gps.connected ?? false
  const connect = () => {
    setBusy(true)
    link.call('remoteid.gps', { from: connected ? null : from ?? null }).catch((e: unknown) => showError(title, e)).finally(() => { setBusy(false) })
  }
  const emergency = async () => {
    const on = !state?.emergency
    if (on && !(await confirm({ title: 'Remote ID Emergency', text: 'Are you sure you want to declare Remote ID Emergency?', action: 'Declare', danger: true }))) return
    link.call('remoteid.emergency', { on }).catch((e: unknown) => showError(title, e))
  }
  const led = (s: { text: string; tone: RemoteIdState['comms']['tone'] } | undefined) => <><Dot {...(s && s.tone !== 'off' && { tone: s.tone })} /><span className="s14">{s?.text ?? '–'}</span></>
  return (
    <div className="col g8">
      <Card title="Remote ID Status">
        <KeyValue name="ARM Status">{led(state?.arm)}</KeyValue>
        <KeyValue name="RID Comms">{led(state?.comms)}</KeyValue>
        <KeyValue name="GCS GPS">{led(state?.gps)}</KeyValue>
        <Button variant={state?.emergency ? 'default' : 'danger'} disabled={!state?.found && !state?.emergency} onClick={() => void emergency()}>{state?.emergency ? 'End the emergency' : 'Declare an emergency'}</Button>
      </Card>
      <Card title="Operations">
        <Text name="Operator ID" setting="ODID_OP_ID" hint="Without the secret part at its end" />
        <Pick name="Oper. ID Type" setting="ODID_OP_ID_type" options={operatorTypes} />
        <Pick name="Self ID Type" setting="ODID_SELF_ID_type" options={selfTypes} />
        <Text name="Self ID Desc" setting="ODID_SELF_ID" max={23} hint="These fields are optional in the USA. They can also be set in the ArduRemoteID device." />
      </Card>
      <Card title="UAS ID">
        <Text name="UAS ID" setting="ODID_UAS_ID" max={20} />
        <Pick name="UAS ID Type" setting="ODID_UAS_ID_type" options={idTypes} />
        <Pick name="UA Type" setting="ODID_UA_type" options={uaTypes} />
        <p className="s12 t3">Optional settings. Typically these are set in the ArduRemoteID device instead.</p>
      </Card>
      {can.ports && <Card title="GPS of the operator">
        <EndpointRows prefix={gpsKeys} name="GPS on" baud={9600} disabled={connected} />
        <KeyValue name="Position" value={<GpsText gps={state?.gps.fix} />} />
        <div className="fx g8"><Button onClick={() => setLines(viewing ? undefined : [])}>{viewing ? 'Hide what it sends' : 'Show what it sends'}</Button><span className="grow" /><Button variant={connected ? 'default' : 'primary'} busy={busy} disabled={!connected && !from} onClick={connect}>{connected ? 'Disconnect' : 'Connect Base GPS'}</Button></div>
        {viewing && <pre className="olast sel-text" aria-label="What the GPS sends" tabIndex={0} style={{ minHeight: 90 }}>{lines.slice(-60).map((l, i) => <span key={i} className={l.used ? 'gn' : undefined}>{l.text}{'\n'}</span>)}</pre>}
      </Card>}
      <Bar status={state?.status.text || 'Waits for a vehicle with a Remote ID transmitter'} tone={state?.status.tone ?? 'off'} />
    </div>
  )
}
const Text = (o: { name: string; setting: string; hint?: string; max?: number }) => <SettingText {...o} width={260} onCard />
const Pick = (o: { name: string; setting: string; options: { value: number; label: string }[] }) =>
  <SettingSelect {...o} first={identityOf.start[o.setting as keyof typeof identityOf.start] ?? 0} width={260} onCard />
