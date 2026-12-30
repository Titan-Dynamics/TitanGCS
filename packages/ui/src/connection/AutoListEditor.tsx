import './AutoListEditor.css'
import { parseAutoList, type AutoEntry } from '@tgcs/core/link/auto-list.ts'
import { Button, IconButton } from '../components/Button.tsx'
import { Card } from '../components/Card.tsx'
import { Checkbox } from '../components/Checkbox.tsx'
import { Field } from '../components/Field.tsx'
import { NumberField } from '../components/NumberField.tsx'
import { Select } from '../components/Select.tsx'
import { useSetting } from '../stores/settings.ts'
import { useStreams, type Stream } from '../video/presets.ts'

/** The last is TAK's: Cursor on Target from a multicast group, and no link to a vehicle. */
const kinds = { 'Udp Inbound': 'UDP, listen', 'Udp Outbound': 'UDP, to a host', 'Tcp Outbound': 'TCP, to a host', 'Tcp Inbound': 'TCP, listen', 'Serial Outbound': 'Serial, any port', 'Udp Multicast': 'UDP multicast, listen' }
type Kind = keyof typeof kinds
const kindOf = (e: AutoEntry): Kind => (e.Format === 'CoT' ? 'Udp Multicast' : `${e.Protocol} ${e.Direction}` as Kind)

/** What announces itself over zeroconf is found and asked about, never connected to by itself. MainV2.cs StartUDPMavlink */
export function NetworkDiscovery() {
  const [discover, setDiscover] = useSetting('auto_discover', true)
  return (
    <section className="col g8" aria-label="Network discovery">
      <h3 className="cap">Network discovery</h3>
      <Checkbox checked={discover} onChange={setDiscover}>Find vehicles and cameras on this network, and ask before connecting</Checkbox>
    </section>
  )
}

/** TP's `AutoConnect` list, which TP leaves to its config.xml: what is listened for, or tried, as the app starts. */
export function AutoListEditor() {
  const [json, setJson] = useSetting('AutoConnect', ''), video = useStreams()
  const list = parseAutoList(json)
  const save = (next: AutoEntry[]) => setJson(JSON.stringify(next))
  const change = (at: number, c: Partial<AutoEntry>) => save(list.map((e, i) => (i === at ? { ...e, ...c } : e)))
  return (
    <section className="col g8 auto-list" aria-label="Connect automatically">
      <div className="fx g8"><h3 className="cap grow">Connect automatically</h3>
        <Button size="small" disabled={json === '' && video.first} onClick={() => { setJson(null); video.reset() }}>Defaults</Button>
        <Button size="small" icon="plus" onClick={() => save([...list, { Label: 'New', Enabled: false, Port: 14552, Protocol: 'Udp', Format: 'MAVLink', Direction: 'Inbound', ConfigString: '' }])}>Add</Button>
      </div>
      {list.length > 0 && (
        <Card className="entries">
          <div className="row cap" aria-hidden><span /><span>Name</span><span>Type</span><span>Host</span><span>Port or baud</span><span /></div>
          {list.map((e, i) => (
            <div className="row" key={i}>
              <Checkbox checked={e.Enabled} label={`Use ${e.Label}`} onChange={(on) => change(i, { Enabled: on })} />
              <Field onCard small aria-label="Name" value={e.Label} onChange={(v) => change(i, { Label: v })} />
              <Select onCard small label={`Kind of ${e.Label}`} value={kindOf(e)} options={Object.entries(kinds).map(([value, label]) => ({ value: value as Kind, label }))}
                onChange={(k) => change(i, k === 'Udp Multicast' ? { Protocol: 'Udp', Direction: 'Inbound', Format: 'CoT', ...(e.Format !== 'CoT' && { ConfigString: '239.2.3.1', Port: 6969 }) }
                  : { Protocol: k.split(' ')[0] as AutoEntry['Protocol'], Direction: k.split(' ')[1] as AutoEntry['Direction'], Format: 'MAVLink' })} />
              {e.Format === 'CoT' || (e.Direction === 'Outbound' && e.Protocol !== 'Serial') ? <Field onCard small className="num" aria-label={`Host of ${e.Label}`} value={e.ConfigString} onChange={(v) => change(i, { ConfigString: v })} /> : <span />}
              <NumberField onCard small aria-label={e.Protocol === 'Serial' ? `Baud rate of ${e.Label}` : `Port of ${e.Label}`} min={1} max={e.Protocol === 'Serial' ? 4_000_000 : 65535} value={e.Port} onChange={(v) => change(i, { Port: v })} />
              <IconButton icon="x" iconSize={14} label={`Remove ${e.Label}`} onClick={() => save(list.filter((_, j) => j !== i))} />
            </div>
          ))}
        </Card>
      )}
      <div className="fx g8"><h3 className="cap grow">Video</h3>
        <Button size="small" icon="plus" aria-label="Add video" onClick={() => { video.setOwn([...video.own, { label: 'New', url: '', on: false }]) }}>Add</Button>
      </div>
      <Card className="entries">
        <div className="row video cap" aria-hidden><span /><span>Name</span><span>URL</span><span /></div>
        {video.app.map((s) => (
          <div className="row video" key={s.label}>
            <Checkbox checked={s.on} label={`Use ${s.label}`} onChange={(on) => { video.tick(s.label, on) }} />
            <span className="el">{s.label}</span><span className="t2 el sel-text">{s.url}</span><span />
          </div>
        ))}
        {video.own.map((s, i) => {
          const change = (c: Partial<Stream>) => { video.setOwn(video.own.map((x, j) => (j === i ? { ...x, ...c } : x))) }
          return (
            <div className="row video" key={i}>
              <Checkbox checked={s.on} label={`Use ${s.label}`} onChange={(on) => { change({ on }) }} />
              <Field onCard small aria-label="Name" value={s.label} onChange={(label) => { change({ label }) }} />
              <Field onCard small aria-label={`URL of ${s.label}`} placeholder="rtsp://host:8554/stream" value={s.url} onChange={(url) => { change({ url }) }} />
              <IconButton icon="x" iconSize={14} label={`Remove ${s.label}`} onClick={() => { video.setOwn(video.own.filter((_, j) => j !== i)) }} />
            </div>
          )
        })}
      </Card>
    </section>
  )
}
