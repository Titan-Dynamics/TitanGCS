/** The streams known by name, the app's and a person's own, and which of them begin by themselves. */
import { cameraDefaults } from '@tgcs/core/api/services-camera.ts'
import { videoPresets, type VideoPreset } from '@tgcs/core/camera/presets.ts'
import { addressSource, withScheme, type VideoSource } from '@tgcs/core/camera/stream.ts'
import { readSetting, useSetting } from '../stores/settings.ts'

export const CAMERA_PORT = 'SITL_CameraPort'
/** The port of the simulator's camera: a settings file can have anything. */
export const cameraPort = (kept = readSetting(CAMERA_PORT, cameraDefaults.port)): number =>
  (Number.isInteger(kept) && kept >= 1024 && kept <= 65_535 ? kept : cameraDefaults.port)
const ours = (): readonly VideoPreset[] => videoPresets({ sitl: cameraPort(), hereLink: readSetting('herelinkip', '') })

/** `on`: it begins by itself */
export interface Stream extends VideoPreset { on: boolean }
/** AUTO: the names of the app's that begin by themselves, with a comma between them. OWN: a person's own, as JSON. */
const AUTO = 'Video_auto', AT_FIRST = 'SITL', OWN = 'Video_streams'
const ticked = (names: string): Stream[] => ours().map((p) => ({ ...p, on: names.split(',').includes(p.label) }))
export function ownStreams(json: string): Stream[] {
  try {
    const list: unknown = JSON.parse(json || '[]')
    return !Array.isArray(list) ? [] : list.flatMap((e: Partial<Record<keyof Stream, unknown>> | null) =>
      (typeof e?.label === 'string' && typeof e.url === 'string' ? [{ label: e.label, url: e.url, on: e.on === true }] : []))
  } catch { return [] }
}
/** One whose address says nothing yet can't be played. */
const playable = (all: readonly Stream[]): (Stream & { source: VideoSource })[] => all.flatMap((s) => {
  const url = withScheme(s.url, 'rtsp'), source = url ? addressSource(url) : undefined
  return source ? [{ on: s.on, label: s.label.trim() || url, url, source }] : []
})
/** What plugins offer (host.video.offer): known by name while it is offered, and it begins by itself, as the simulator's does. */
let offered: readonly VideoPreset[] = []
const watching = new Set<() => void>()
/** Returns what takes the offer back. */
export function offerStream(stream: VideoPreset): () => void {
  const change = (next: readonly VideoPreset[]): void => { offered = next; for (const tell of watching) tell() }
  change([...offered, stream])
  return () => { change(offered.filter((o) => o !== stream)) }
}
export const onOffered = (tell: () => void): (() => void) => { watching.add(tell); return () => { watching.delete(tell) } }
export const presets = () => playable([...ticked(readSetting(AUTO, AT_FIRST)), ...ownStreams(readSetting(OWN, '')), ...offered.map((o) => ({ ...o, on: true }))])

/** For Connection Options. `first`: they are as they were at first. */
export function useStreams() {
  const [names, setNames] = useSetting(AUTO, AT_FIRST), [json, setJson] = useSetting(OWN, '')
  const app = ticked(names), own = ownStreams(json)
  return {
    app, own, first: names === AT_FIRST && json === '',
    tick: (label: string, on: boolean) => { setNames(app.filter((s) => (s.label === label ? on : s.on)).map((s) => s.label).join(',')) },
    setOwn: (list: readonly Stream[]) => { setJson(list.length ? JSON.stringify(list) : null) },
    reset: () => { setNames(null); setJson(null) },
  }
}
