/**
 * What TAK sends, on the maps: the objects the link host read from the Cursor on Target output's connection (outputs/src/streams.ts),
 * and from TAK's group of the local network, which is listened to as a link is (Connection: TAK, with its Disconnect). The map's
 * settings hide the layer (Overlays, Cursor on Target), and with it what the plugins draw, which is Cursor on Target as well.
 */
import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import type { CotObject } from '@tgcs/core/outputs/cot-objects.ts'
import type { MapName, MapObject } from '@tgcs/plugins'
import { parseAutoList } from '@tgcs/core/link/auto-list.ts'
import { link } from '../stores/clients.ts'
import { onSettings, readSetting, useSetting } from '../stores/settings.ts'
import { MapObjects } from './objects.tsx'

export const SHOW_COT = 'Map_ShowCot'
/**
 * TAK's group of the local network is listened to. Not kept: as a UDP port for MAVLink, one that was disconnected is listened to
 * again when the app next starts, if it connects by itself. `left`: it was disconnected here, and so is offered again.
 * `heard`: how many of TAK's devices the network has, while it is not connected and vehicles are looked for (auto_discover).
 */
const useTakLink = create<{ on: boolean; left: boolean; heard: number }>(() => ({ on: false, left: false, heard: 0 }))
export const useTakHeard = (): number => useTakLink((s) => s.heard)
export const useTakLeft = (): boolean => useTakLink((s) => s.left)
export const useTakListening = (): [boolean, (on: boolean) => void] => [useTakLink((s) => s.on), (on) => { useTakLink.setState({ on, left: !on, heard: 0 }) }]
const TAK_HOST_FIRST = '239.2.3.1', TAK_PORT_FIRST = 6969
const isGroup = (group: string): boolean => /^\d+(\.\d+){3}$/.test(group) && Number(group.split('.')[0]) >= 224 && Number(group.split('.')[0]) <= 239 && group.split('.').every((n) => Number(n) <= 255)
/**
 * TAK's row of Connection Options' list (the first of the kind CoT): whether it connects as the app starts, and where TAK's
 * devices tell each other where they are. ATAK's SA Multicast with no row, and for a group or a port that is none.
 */
export function takEntry(json: string): { auto: boolean; group: string; port: number } {
  const e = parseAutoList(json).find((x) => x.Format === 'CoT'), group = e?.ConfigString.trim() ?? ''
  return { auto: e?.Enabled === true, group: isGroup(group) ? group : TAK_HOST_FIRST, port: e && e.Port <= 65535 ? e.Port : TAK_PORT_FIRST }
}
export function useTakAddress(): string {
  const { group, port } = takEntry(useSetting('AutoConnect', '')[0])
  return `${group}:${port}`
}
const useTak = create<{ objects: CotObject[] }>(() => ({ objects: [] }))
let listening = false
export function followTak(): void {
  if (listening) return
  listening = true
  link.on('cot', (objects) => { useTak.setState({ objects }) })
  // TAK's devices on the local network are heard as the app starts, as TAK's own apps hear each other, until it is disconnected
  useTakLink.setState({ on: takEntry(readSetting('AutoConnect', '')).auto })
  link.on('cotHeard', (heard) => { useTakLink.setState({ heard }) })
  let sent = ''
  const hear = (again = false) => {
    const on = useTakLink.getState().on, probe = !on && readSetting('auto_discover', true)
    const { group, port } = takEntry(readSetting('AutoConnect', '')), to = { group, port }, now = `${on} ${probe} ${group}:${port}`
    if (now === sent && !again) return
    sent = now
    void link.call('cot.listen', { on, probe, ...to }).catch(() => undefined)
  }
  useTakLink.subscribe(() => { hear() })
  onSettings(() => { hear() })
  link.onAttach(() => {
    hear(true)
    void link.call('cot.objects', {}).then((objects) => { useTak.setState({ objects }) }, () => {})
  })
}
/** One of TAK's as the maps and the plugins have it: its uid is its id. */
export const shown = (o: CotObject): MapObject => ({
  id: o.uid, at: { lat: o.lat, lng: o.lng }, type: o.type,
  ...(o.name !== undefined && { name: o.name }), ...(o.remarks !== undefined && { remarks: o.remarks }), ...(o.course !== undefined && { course: o.course }), ...(o.speed !== undefined && { speed: o.speed }),
  ...(o.line && { line: o.line }), ...(o.polygon && { polygon: o.polygon }), ...(o.radius !== undefined && { radius: o.radius }),
  ...(o.color !== undefined && { color: o.color }), ...(o.fill !== undefined && { fill: o.fill }), ...(o.opacity !== undefined && { opacity: o.opacity }), ...(o.width !== undefined && { width: o.width }),
})
/** What TAK has sent, as it is now: for a plugin that asks. */
export function takObjects(): MapObject[] {
  followTak()
  return useTak.getState().objects.map(shown)
}
/** How many of TAK's objects there are now. */
export const useTakCount = (): number => useTak((s) => s.objects.length)
export function TakLayer({ map = 'fly' }: { map?: MapName }) {
  const [on] = useSetting(SHOW_COT, true)
  useEffect(followTak, [])
  const all = useTak((s) => s.objects)
  const objects = useMemo(() => all.map(shown), [all])
  return on && objects.length > 0 ? <MapObjects id={`tak-${map}`} objects={objects} /> : null
}
