/** Words of the log list, the log download and the Telemetry Logs page. TP Utilities/LogIndexText.cs, LogDownloadText.cs and TelemetryLogIndex.cs. */
import { enumWords } from '../mavlink/names.ts'
import { clockText, stampTime } from '../util/time.ts'

/** '00:53:16', and 00:00:00 for none */
export const durationText = (seconds: number): string => clockText(seconds > 0 ? seconds : 0, { round: 'round', hours: 'always', pad: 'all' })
export function distanceText(meters: number, locale?: string): string {
  const n = (x: number, d: number) => x.toLocaleString(locale, { minimumFractionDigits: d, maximumFractionDigits: d })
  return meters < 10_000 ? `${n(meters, 0)} m` : `${n(meters / 1000, 1)} km`
}

/** Breaks a path over lines after its slashes. */
export function wrapPath(path: string, width: number, measure: (s: string) => number): string[] {
  const lines: string[] = []
  let line = ''
  // the two slashes a network path starts with stay together
  for (const part of path.match(/[^\\/]*[\\/]+|[^\\/]+$/g) ?? []) {
    if (line !== '' && measure(line + part) > width) {
      lines.push(line)
      line = ''
    }
    line += part
    while (line.length > 1 && measure(line) > width) {
      let fits = line.length - 1
      while (fits > 1 && measure(line.slice(0, fits)) > width) fits--
      lines.push(line.slice(0, fits))
      line = line.slice(fits)
    }
  }
  if (line !== '') lines.push(line)
  return lines
}

export interface TlogItem<T = unknown> { system: string; start: number; /** seconds */ duration: number | null; size: number; relativePath: string; entry: T }
export interface TlogGroup<T = unknown> { key: string; name: string; /** too small, or without a heartbeat: they come last */ aside: boolean; logs: TlogItem<T>[] }
const LONGEST_RUN = 2 * 86_400_000
const ACRONYMS = new Set(['VTOL', 'GCS', 'ADSB', 'SITL', 'UAV', 'IMU', 'GPS', 'ODID'])

/** "VTOL_TILTROTOR" to "VTOL Tiltrotor"; a name of the user's own stays. */
export const typeFolderName = (folder: string): string => (/[a-z]/.test(folder) ? folder : enumWords(folder, { keep: ACRONYMS, digits: true }))

/** The telemetry logs by the folder the sorting put them in, newest first. */
export function groupTlogs<T extends { relativePath: string; size: number; modified: number }>(entries: readonly T[]): TlogGroup<T>[] {
  const groups = new Map<string, TlogGroup<T>>()
  for (const entry of entries) {
    const folders = entry.relativePath.split(/[\\/]+/).filter(Boolean)
    const file = folders.pop() ?? ''
    const first = folders[0]?.toUpperCase()
    let [key, name, system, aside] = ['', 'Not sorted yet', '', false]
    if (first === 'SMALL' || first === 'BAD') [key, name, system, aside] = [first, first === 'SMALL' ? 'Too small to play' : 'Without a heartbeat', folders.slice(1).join(' · '), true]
    else if (first === 'SITL' && folders.length > 1) [key, name, system] = [`SITL/${folders[1]}`, `SITL · ${typeFolderName(folders[1]!)}`, folders.slice(2).join(' · ')]
    else if (first) [key, name, system] = [folders[0]!, typeFolderName(folders[0]!), folders.slice(1).join(' · ')]
    const id = key.toLowerCase()
    const group = groups.get(id) ?? { key, name, aside, logs: [] }
    groups.set(id, group)
    const start = stampTime(file)
    const run = start === undefined ? 0 : entry.modified - start
    group.logs.push({ system, start: start ?? entry.modified, duration: run > 0 && run <= LONGEST_RUN ? run / 1000 : null, size: entry.size, relativePath: entry.relativePath, entry })
  }
  for (const g of groups.values()) g.logs.sort((a, b) => b.start - a.start || a.relativePath.localeCompare(b.relativePath, 'en', { sensitivity: 'base' }))
  return [...groups.values()].sort((a, b) => Number(a.aside) - Number(b.aside) || b.logs[0]!.start - a.logs[0]!.start || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
}
