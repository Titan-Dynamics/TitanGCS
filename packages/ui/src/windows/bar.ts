/** The windows that were minimized, as the bar at the left has them until they are closed, and as they are kept from one start of the app to the next. */
import { clamp } from '@tgcs/core/util/math.ts'
import { iconNames, type IconName } from '../theme/Icon.tsx'

export interface OnBar {
  id: string
  title: string
  icon: IconName
  /** what it is opened again with, where its id does not say it all (again.ts) */
  data?: unknown
}
export const barKey = 'Interface_Minimized'

export const writeBar = (bar: readonly OnBar[]): string | null => (bar.length ? JSON.stringify(bar) : null)
/** What can't be read is left out. */
export function readBar(text: string): readonly OnBar[] {
  let kept: unknown
  try { kept = JSON.parse(text) } catch { return [] }
  if (!Array.isArray(kept)) return []
  const seen = new Set<string>()
  return kept.flatMap((o: Partial<OnBar> | null) => {
    if (typeof o?.id !== 'string' || typeof o.title !== 'string' || seen.has(o.id)) return []
    seen.add(o.id)
    return [{ id: o.id, title: o.title, icon: iconNames.find((i) => i === o.icon) ?? 'tools', ...(o.data !== undefined && { data: o.data }) }]
  })
}
/** The list with one of it at another place. */
export function moved<T>(list: readonly T[], from: number, to: number): readonly T[] {
  const rest = list.filter((_, i) => i !== from)
  return from in list ? [...rest.slice(0, to), list[from]!, ...rest.slice(to)] : list
}
/** The place that one dragged `by` px from its own is nearest to, where each has `pitch` px. */
export const placeAt = (from: number, by: number, pitch: number, count: number): number => clamp(from + Math.round(by / pitch), 0, count - 1)
