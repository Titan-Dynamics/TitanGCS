/** SETUP, ESP8266 Setup: the Wi-Fi bridge on the vehicle's telemetry port. TP ConfigHWESP8266.cs and its Layout. */
import type { VehicleKey } from '@tgcs/core/api/link.ts'
import { useCallback, useEffect, useState } from 'react'
import { espError, MOST_LETTERS, type EspSettings, type EspState } from '@tgcs/core/modules/esp8266.ts'
import { Button, Card, Checkbox, confirm, Field, KeyValue, NumberField, Select, showError, showMessage, working } from '../../../components/index.ts'
import { link, useSelectedKey } from '../../../stores/index.ts'
import { disarmed } from '../../../shell/commands.ts'
import { SetupPage } from '../mandatory/parts.tsx'

const BAUDS = [57600, 115200, 230400, 460800, 921600]
/** One for each vehicle, so that what one's module answers late isn't shown, and saved, as another's. */
export default function Esp8266() {
  const vehicle = useSelectedKey()
  return <Module key={vehicle} vehicle={vehicle} />
}
function Module({ vehicle }: { vehicle: VehicleKey | undefined }) {
  const [now, setNow] = useState<EspState | null>(), [s, setS] = useState<EspSettings>(), [seen, setSeen] = useState(false)
  // reading asks the module for its settings and changes nothing, as TP does when the page opens
  const look = useCallback(() => {
    if (!vehicle) return
    setNow(undefined)
    link.call('esp8266.read', { vehicle }).then((r) => {
      setNow(r)
      setS(r ?? undefined)
    }, (e: unknown) => {
      setNow(null)
      void showError('ESP8266 Setup', e)
    })
  }, [vehicle])
  useEffect(look, [look])
  if (!now || !s) return (
    <SetupPage title="ESP8266 Setup" width={1100}><Card title={now === undefined ? 'Looking for the module' : 'No module has answered'}>
      <p className="t2">{now === undefined ? 'Asking it for its settings' : 'Connect to the vehicle over it, or over another port while it is on a telemetry port of the vehicle.'}</p><div><Button disabled={now === undefined} onClick={look}>Look Again</Button></div></Card></SetupPage>
  )
  const set = (c: Partial<EspSettings>) => setS({ ...s, ...c })
  const wrong = espError(s)
  const save = async () => {
    // the link may be over it
    if (!(await disarmed(vehicle!, 'ESP8266 Setup')) || !(await confirm({ title: 'ESP8266 Setup', text: 'Save and restart the module?', action: 'Save', danger: true }))) return
    if (await working('ESP8266 Setup', (o) => link.call('esp8266.write', { vehicle: vehicle!, settings: s }, o).then(() => true))) await showMessage('ESP8266 Setup', 'The module has its settings, and restarts.')
  }
  const reset = async () => {
    if (!(await confirm({ title: 'ESP8266 Setup', text: 'Reset the module to factory settings?', action: 'Reset', danger: true }))) return
    if (await working('ESP8266 Setup', () => link.call('esp8266.reset', { vehicle: vehicle! }).then(() => true))) look()
  }
  const address = (name: string, key: 'ip' | 'subnet' | 'gateway') => <KeyValue name={name}><Field small width={170} aria-label={name} value={s[key]} onChange={(v) => set({ [key]: v })} /></KeyValue>
  return (
    <SetupPage title="ESP8266 Setup" width={1100}>
      <Card title="Wi-Fi">
        <KeyValue name="Join a network" hint="Off: the module makes a network of its own"><Checkbox checked={s.join} onChange={(join) => set({ join })}>Join</Checkbox></KeyValue>
        <KeyValue name="Network name"><Field small width={230} aria-label="Network name" maxLength={MOST_LETTERS} value={s.ssid} onChange={(ssid) => set({ ssid })} /></KeyValue>
        <KeyValue name="Password" hint={<Checkbox checked={seen} onChange={setSeen}>Show</Checkbox>}><Field small width={230} type={seen ? 'text' : 'password'} aria-label="Password" maxLength={MOST_LETTERS} value={s.password} onChange={(password) => set({ password })} /></KeyValue>
        <KeyValue name="Channel"><NumberField small width={110} aria-label="Channel" decimals={0} min={1} max={13} value={s.channel} onChange={(channel) => set({ channel })} /></KeyValue>
        <KeyValue name="Baud" hint="That of the vehicle's port it is on"><Select label="Baud" width={110} value={s.baud} options={[...new Set([...BAUDS, s.baud])].map((b) => ({ value: b, label: String(b) }))} onChange={(baud) => set({ baud })} /></KeyValue>
        {s.join && <>{address('Address', 'ip')}{address('Subnet mask', 'subnet')}{address('Gateway', 'gateway')}</>}
        <KeyValue name="Save and restart the module" hint={wrong && <span className="yl">{wrong}</span>}><Button variant="primary" disabled={!!wrong} onClick={() => void save()}>Save Settings</Button></KeyValue>
        <KeyValue name="Back to how it came"><Button variant="danger-text" onClick={() => void reset()}>Reset to Defaults</Button></KeyValue>
      </Card>
      <Card title="The module now">
        {[['Network', now.join ? 'Joined' : 'Its own'], ['Address', now.address], ["UDP ports, this computer's and its own", `${now.hostPort}, ${now.clientPort}`], ['Debugging', now.debug ? 'On' : 'Off']].map(([n, v]) => <KeyValue key={n} name={n}><span className="b">{v}</span></KeyValue>)}
      </Card>
    </SetupPage>
  )
}
