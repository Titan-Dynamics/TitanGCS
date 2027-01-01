/** TP ConfigSerial.cs and its Layout. */
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import rules from '../../../../../core/data/SerialOptionRules.json'
import { applyRule, crowded, mavlinkPorts, parseUarts, portsOf, speedText, type SerialRules } from '@tgcs/core/setup/serial.ts'
import type { Write } from '@tgcs/core/setup/types.ts'
import { useMeta } from '../../../params/index.ts'
import { Button, Card, Checkbox, cx, IconButton, KeyValue, NumberField, Popover, Select, showError } from '../../../components/index.ts'
import { link, useParams, useSelectedKey } from '../../../stores/index.ts'
import { About, RebootButton, Said, SetupPage, writeAll } from './parts.tsx'

export default function Serial() {
  const key = useSelectedKey() ?? '', live = useParams(), meta = useMeta(), ports = portsOf(live.keys())
  // What is changed here is kept until Write, as the Parameters page keeps it, by the maintainer: nothing goes to the vehicle
  // as it is picked. The page shows the vehicle's values with these over them
  const [edits, setEdits] = useState<ReadonlyMap<string, number>>(new Map()), [of, setOf] = useState(key), [writing, setWriting] = useState(false)
  if (of !== key) {
    setOf(key)
    setEdits(new Map())
  }
  const waiting = [...edits].filter(([name, value]) => live.has(name) && live.get(name)!.value !== value)
  const params = useMemo(() => (waiting.length === 0 ? live : new Map([...live].map(([name, p]) => [name, edits.has(name) ? { ...p, value: edits.get(name)! } : p]))), [live, edits])
  const stage = (writes: readonly Write[]) => setEdits((was) => {
    const next = new Map(was)
    for (const { name, value } of writes) next.set(name, value)
    return next
  })
  const write = async () => {
    setWriting(true)
    const ok = await writeAll(waiting.map(([name, value]) => ({ name, value })), key)
    setWriting(false)
    if (!ok) return
    setEdits(new Map())
    setChanged(true)
  }
  const [uarts, setUarts] = useState<{ key: string; names: Map<number, string> }>(), [said, setSaid] = useState<string>(), [changed, setChanged] = useState(false), [open, setOpen] = useState<{ port: number; at: DOMRect }>()
  // the names the board has for its ports, by MAVFTP: not every vehicle has them
  useEffect(() => {
    const stop = new AbortController()
    link.call('ftp.read', { vehicle: key, path: '@SYS/uarts.txt' }, { signal: stop.signal }).then((b) => setUarts({ key, names: parseUarts(new TextDecoder().decode(b)) }), () => undefined)
    return () => stop.abort()
  }, [key])
  const nameOf = (n: number) => (uarts?.key === key ? uarts.names.get(n) : undefined)
  // Refresh, by the maintainer: what the vehicle has for its ports now, read again
  const [reading, setReading] = useState(false)
  const refresh = () => {
    const names = ports.flatMap((n) => [`SERIAL${n}_PROTOCOL`, `SERIAL${n}_BAUD`, `SERIAL${n}_OPTIONS`, `BRD_SER${n}_RTSCTS`]).filter((name) => params.has(name))
    setReading(true)
    link.call('params.readNames', { vehicle: key, names }).catch((e: unknown) => showError('Serial Ports', e)).finally(() => setReading(false))
  }
  // the descriptions that come with the app have the first port's names only, and say that the others are the same
  const choices = (n: number, what: 'BAUD' | 'PROTOCOL') => {
    const name = `SERIAL${n}_${what}`, now = Math.round(params.get(name)?.value ?? 0)
    const all = (meta(name)?.values ?? meta(`SERIAL1_${what}`)?.values)?.all.map((v) => ({ value: v.value, label: v.name })) ?? []
    return all.some((v) => v.value === now) ? all : [...all, { value: now, label: what === 'BAUD' ? speedText(now) : `Protocol ${now}` }]
  }
  // TP ConfigSerial.cs: a protocol brings the speed and the options it needs with it
  const protocol = (n: number, value: number) => {
    const r = applyRule(rules as SerialRules, params, n, value, choices(n, 'BAUD').map((s) => s.value))
    stage([{ name: `SERIAL${n}_PROTOCOL`, value }, ...r.writes])
    const name = choices(n, 'PROTOCOL').find((v) => v.value === value)?.label ?? `Protocol ${value}`
    setSaid(r.changed.length > 0 || r.comment ? `SERIAL${n}${nameOf(n) ? ` (${nameOf(n)!})` : ''} to ${name}${r.changed.length > 0 ? `: its ${r.changed.join(' and ')} with it.` : '.'} ${r.comment}` : undefined)
  }
  const count = mavlinkPorts(params, ports)
  /** One of a parameter's values, kept until Write. */
  const pick = (name: string, label: string, options: { value: number; label: string }[], onPick?: (v: number) => void) => (
    <Select label={label} width={190} value={Math.round(params.get(name)?.value ?? 0)} options={options} changed={waiting.some(([n]) => n === name)} disabled={!live.has(name) || writing} onChange={(v) => (onPick ? onPick(v) : stage([{ name, value: v }]))} />
  )
  const valuesOf = (name: string) => {
    const now = Math.round(params.get(name)?.value ?? 0), all = meta(name)?.values?.all.map((v) => ({ value: v.value, label: v.name })) ?? []
    return all.some((v) => v.value === now) ? all : [...all, { value: now, label: String(now) }]
  }
  return (
    <SetupPage title="Serial Ports" width={1100} actions={<div className="fx g8">
      <Button size="small" variant="accent" icon="refresh" busy={reading} disabled={!key || ports.length === 0} onClick={refresh}>Refresh</Button>
      {/* as the Parameters page's: red, with how many there are to write */}
      <Button size="small" variant="danger" icon="ul" disabled={!key || waiting.length === 0} busy={writing} count={waiting.length > 0 && !writing ? waiting.length : undefined} onClick={() => void write()}>{writing ? 'Writing' : 'Write'}</Button>
      {waiting.length > 0 && !writing && <IconButton icon="undo" label="Discard Changes" onClick={() => { setEdits(new Map()); setSaid(undefined) }} />}
    </div>}>
      {ports.length === 0 ? <About>No serial ports</About> : <div className="cards" style={{ '--least': '300px' } as CSSProperties}>
        {ports.map((n) => {
          const p = `SERIAL${n}`, options = `${p}_OPTIONS`, value = Math.round(params.get(options)?.value ?? 0), bits = meta(options)?.bitmask
          return (
            <Card key={n} aria-label={p} className={cx('port', params.get(`${p}_PROTOCOL`)?.value === -1 && 'off')} title={<>{p}{nameOf(n) && <small>{nameOf(n)}</small>}</>}>
              <KeyValue name="Protocol">{pick(`${p}_PROTOCOL`, `Protocol of ${p}`, choices(n, 'PROTOCOL'), (v) => protocol(n, v))}</KeyValue>
              <KeyValue name="Speed">{pick(`${p}_BAUD`, `Speed of ${p}`, choices(n, 'BAUD'))}</KeyValue>
              {params.has(`BRD_SER${n}_RTSCTS`) && <KeyValue name="RTS/CTS">{pick(`BRD_SER${n}_RTSCTS`, `RTS/CTS of ${p}`, valuesOf(`BRD_SER${n}_RTSCTS`))}</KeyValue>}
              {params.has(options) && <KeyValue name="Options">{bits
                ? <Button size="small" aria-label={`Options of ${p}`} onClick={(e) => setOpen(open?.port === n ? undefined : { port: n, at: e.currentTarget.getBoundingClientRect() })}>{value === 0 ? 'None' : `${bits.all.filter((b) => (value & (2 ** b.value)) !== 0).length} set`}</Button>
                : <NumberField aria-label={`Options of ${p}`} width={110} value={value} min={0} decimals={0} changed={waiting.some(([name]) => name === options)} onChange={(v) => v !== undefined && stage([{ name: options, value: v }])} />}</KeyValue>}
            </Card>
          )
        })}
      </div>}
      {open && (() => {
        const name = `SERIAL${open.port}_OPTIONS`, now = Math.round(params.get(name)?.value ?? 0)
        return (
          <Popover anchor={open.at} label={`Options of SERIAL${open.port}`} onClose={() => setOpen(undefined)}>
            <div className="col g6" style={{ padding: 12, maxHeight: 380, overflow: 'auto' }}>
              {meta(name)?.bitmask?.all.map((b) => <Checkbox key={b.value} checked={(now & (2 ** b.value)) !== 0} onChange={(on) => stage([{ name, value: on ? now | (2 ** b.value) : now & ~(2 ** b.value) }])}>{b.name}</Checkbox>)}
            </div>
          </Popover>
        )
      })()}
      {said && <Said tone="good">{said}</Said>}
      {/* more of them on MAVLink than the vehicle has channels for is said; how many there are is not, by the maintainer */}
      {crowded(count) && <Said tone="caution">{crowded(count)}</Said>}
      {/* by the maintainer in place of a card that came with a change: it always says so, and the reboot is beside it once something was changed */}
      {ports.length > 0 && <div className="fx g10"><span className="about">Applies on reboot</span>{changed && <RebootButton danger before={() => setChanged(false)} />}</div>}
    </SetupPage>
  )
}
