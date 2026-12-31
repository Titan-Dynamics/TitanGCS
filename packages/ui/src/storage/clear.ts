import type { StorageKind } from '@tgcs/core/api/services.ts'
import { confirm, toast, working } from '../components/index.ts'
import { countText } from '../logs/vehicle-logs.ts'
import { reloadMap } from '../map/area.ts'
import { services, useLinks } from '../stores/index.ts'
import { formatSize } from '../windows/maps/text.ts'

/** What can be deleted, as SETTINGS lists it. */
export const stored: Readonly<Record<StorageKind, { label: string; title: string; ask: string }>> = {
  terrain: { label: 'Terrain', title: 'Delete terrain', ask: 'Delete all downloaded terrain? Your own GeoTIFF and DTED files stay.' },
  tiles: { label: 'Map tiles', title: 'Delete map tiles', ask: 'Delete all map tiles? Offline and imported maps are deleted too.' },
  logs: { label: 'Flight logs', title: 'Delete flight logs', ask: "Delete all flight logs? This can't be undone." },
  recordings: { label: 'Recordings', title: 'Delete recordings', ask: "Delete all recorded videos and pictures? This can't be undone." },
  sitl: { label: 'SITL logs', title: 'Delete SITL logs', ask: 'Delete all SITL logs?' },
}
/** Asks, deletes them and says what came of it. False when nothing was to be deleted. */
export async function clearStorage(kind: StorageKind): Promise<boolean> {
  const { title, ask } = stored[kind]
  if (!(await confirm({ title, text: ask, action: 'Delete', danger: true }))) return false
  const keep = Object.values(useLinks.getState().links).flatMap((l) => l.tlog ?? [])
  const done = await working(title, (w) => services.call('storage.clear', { kind, keep }, w), { delay: 400 })
  if (kind === 'tiles') reloadMap()
  if (done) toast({ title: `Freed ${formatSize(done.freed)}`, text: done.left > 0 ? `${countText(done.left, 'file')} in use` : undefined })
  return true
}
