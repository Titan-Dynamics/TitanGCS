import { useState, type ReactNode } from 'react'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import { Button, confirm, LinkButton, NumberField, Select } from '../../components/index.ts'
import { readSetting, useField, useSetting, useVehicleList } from '../../stores/index.ts'
import { arm, cancelWaiting, each, howOf, inSwarm, landOf, mode, nameWithId, planes, SWARM_DELAY, takeoffOf, useSaid, useWaiting } from './commands.ts'
import { useSwarmRun } from './run.ts'

export const useSwarmList = (): VehicleInfo[] => useVehicleList().filter(inSwarm)
export function VehicleSelect({ label, value, list, onChange, disabled }: { label: string; value: string | undefined; list: readonly VehicleInfo[]; onChange(key: string): void; disabled?: boolean }) {
  return <Select label={label} width={230} value={value} options={list.map((v) => ({ value: v.key, label: nameWithId(v) }))} onChange={onChange} disabled={disabled ?? false} />
}
/** GPS, armed, mode and height of one, and what it last answered. TP Swarm/Status.cs. */
export function Person({ vehicle: v, children, role }: { vehicle: VehicleInfo; children?: ReactNode; role?: string }) {
  const gps = useField('gpsstatus', 0, v.key), armed = useField('armed', false, v.key), modeNow = useField('mode', '', v.key), alt = useField('alt', 0, v.key), speed = useField('groundspeed', 0, v.key)
  const said = useSaid((s) => s.said[v.key])
  const distance = useSwarmRun((s) => s.status?.crafts.find((c) => c.key === v.key)?.distance)
  const running = useSwarmRun((s) => s.kind !== undefined)
  return (
    <div className="swarm-person s12">
      <span className="b">{nameWithId(v)}</span>
      {role && <span className="cy">{role}</span>}
      <span className={gps >= 3 ? 'gn' : 'rd'}>{gps >= 3 ? 'GPS OK' : 'GPS Bad'}</span>
      <span>{armed ? 'Armed' : 'Disarmed'}</span><span>{modeNow}</span>
      <span className="n t2">{alt.toFixed(0)} m, {speed.toFixed(0)} m/s</span>
      {running && distance !== undefined && <span className={distance === null ? 'rd' : 'cy'}>{distance === null ? 'nothing heard' : `${distance.toFixed(0)} m off`}</span>}
      {said && <span className={said.state === 'bad' ? 'rd' : 't3'}>{said.text}</span>}
      {children}
    </div>
  )
}
/** Seconds between one aircraft and the next, for every command to several. */
export function DelayField({ disabled }: { disabled?: boolean }) {
  const [delay, setDelay] = useSetting(SWARM_DELAY, 0)
  return <NumberField aria-label="Delay" start="Delay" data-tip="Between aircraft" value={delay} min={0} max={60} step={1} decimals={1} unit="s" width={112} onChange={setDelay} disabled={disabled ?? false} />
}
/** How many wait their turn, and an end to it. */
export function Waiting() {
  const n = useWaiting((s) => s.waiting.size)
  if (!n) return null
  return <span className="fx g6 s12 t2">{n} waiting<LinkButton onClick={cancelWaiting}>Cancel</LinkButton></span>
}
/** Asks first where several planes would do it at once, with no Delay. */
export async function together(name: 'Takeoff' | 'Land', to: readonly VehicleInfo[]): Promise<boolean> {
  const n = planes(to).length
  if (n < 2 || Number(readSetting(SWARM_DELAY, 0)) > 0) return true
  return confirm({ title: name, text: name === 'Takeoff' ? `${n} planes will take off together.` : `${n} planes will land together.`, action: name })
}
/** TP's buttons over a swarm: all but the leader, except Land. */
export function Commands({ followers, all, height, land = true }: { followers: readonly VehicleInfo[]; all: readonly VehicleInfo[]; height: number; land?: boolean }) {
  const [busy, setBusy] = useState(false)
  const buttons: [string, readonly VehicleInfo[], Parameters<typeof each>[2]][] = [
    ['Guided', followers, [mode('GUIDED')]],
    ['Arm', followers, [arm(true)]],
    ['Takeoff', followers, takeoffOf(height)],
    ['Auto', followers, [mode('AUTO')]],
    ['Disarm', followers, [arm(false)]],
    ...(land ? [['Land', all, landOf] as [string, readonly VehicleInfo[], Parameters<typeof each>[2]]] : []),
  ]
  const send = async (name: string, to: readonly VehicleInfo[], steps: Parameters<typeof each>[2]) => {
    if ((name === 'Takeoff' || name === 'Land') && !(await together(name, to))) return
    setBusy(true)
    // the buttons are back once those that don't wait have it
    void each(to, name, steps, { now: name === 'Disarm', started: () => setBusy(false) }).finally(() => setBusy(false))
  }
  return (
    <div className="fx g8" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
      {buttons.map(([name, to, steps]) => (
        <Button key={name} size="small" disabled={busy || to.length === 0} tip={name === 'Takeoff' || name === 'Land' ? howOf(name, to, height) : undefined} onClick={() => void send(name, to, steps)}>{name}</Button>
      ))}
      <DelayField />
      <Waiting />
    </div>
  )
}
export function Ended() {
  const { ended, written, status, kind } = useSwarmRun()
  const text = kind ? status?.text ?? 'Starting' : ended
  return (
    <div role="status" className="s12 t2" style={{ whiteSpace: 'pre-line' }}>
      {text ?? 'Nothing is sent until Start is pressed.'}
      {!kind && written.length > 0 && `\nWritten to the vehicles, and not put back:\n${written.join('\n')}`}
    </div>
  )
}
