import { Card, Field, KeyValue, NumberField, Segmented } from '../../components/index.ts'
import { useSelectedKey, useSetting } from '../../stores/index.ts'
import { OutputBar, useOutput } from './parts.tsx'

/** TP Controls/SerialSupportProxy.cs: the link, to somebody who helps from elsewhere. */
export default function SupportProxy() {
  const state = useOutput('proxy'), vehicle = useSelectedKey() !== undefined
  const [udp, setUdp] = useSetting('SerialSupportProxy_UDP', true)
  const kind = udp ? 'UDP' : 'TCP'
  const [host, setHost] = useSetting(`${kind}_host_SerialSupportProxy`, 'support.ardupilot.org')
  const [port, setPort] = useSetting(`${kind}_port_SerialSupportProxy`, 1)
  return (
    <div className="col g8">
      <Card title="Support server">
        <KeyValue name="Over"><Segmented label="Over" value={kind} options={[{ value: 'UDP', label: 'UDP' }, { value: 'TCP', label: 'TCP' }]} onChange={(v) => { if (!state.running) setUdp(v === 'UDP') }} look="card" /></KeyValue>
        <KeyValue name="Host"><Field onCard aria-label="Host" width={230} value={host} onChange={setHost} disabled={state.running} /></KeyValue>
        <KeyValue name="Port" hint="The one the engineer gave you"><NumberField onCard aria-label="Port" width={230} value={port} onChange={setPort} min={1} max={65535} decimals={0} disabled={state.running} /></KeyValue>
        <p className="s12 yl">The engineer at the other end can control the vehicle and change its settings.</p>
      </Card>
      <OutputBar state={state} title="Support Proxy" make={() => (vehicle && host.trim() ? { id: 'proxy', to: { kind: udp ? 'udpcl' : 'tcp', host: host.trim(), port } } : undefined)} />
    </div>
  )
}
