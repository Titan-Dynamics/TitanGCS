/**
 * What TAK sends, on the maps: the objects the link host read from the Cursor on Target output's connection (outputs/src/streams.ts),
 * and from a multicast group of the local network while that is listened to: the Cursor on Target window's Receive CoT from TAK,
 * which is off at first and kept. The map's settings hide the layer (Overlays, Cursor on Target), and with it what the plugins
 * draw, which is Cursor on Target as well.
 */
import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import type { CotObject } from '@tgcs/core/outputs/cot-objects.ts'
import type { MapName, MapObject } from '@tgcs/plugins'
import { inBrowser } from '../stores/browser.ts'
import { link } from '../stores/clients.ts'
import { onSettings, readSetting, useSetting } from '../stores/settings.ts'
import { cotSource } from '../windows/outputs/cot-settings.ts'
import { MapObjects } from './objects.tsx'

export const SHOW_COT = 'Map_ShowCot'
const LISTEN = 'CoT_listen'
/** TAK's group is listened to, until it is turned off or disconnected: it is again as the app next starts. */
export const useTakListening = () => useSetting<boolean>(LISTEN, false)
const useTak = create<{ objects: CotObject[] }>(() => ({ objects: [] }))
let listening = false
export function followTak(): void {
  if (listening) return
  listening = true
  link.on('cot', (objects) => { useTak.setState({ objects }) })
  let sent = ''
  const hear = (again = false) => {
    const source = !inBrowser && readSetting(LISTEN, false) ? cotSource(readSetting) : '', to = typeof source === 'string' ? null : source, now = JSON.stringify(to)
    if (now === sent && !again) return
    sent = now
    void link.call('cot.listen', { to }).catch(() => undefined)
  }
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
