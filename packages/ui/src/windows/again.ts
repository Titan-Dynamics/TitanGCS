/** Opens a window that was on the bar when the app was closed, by what its id begins with. */
import type { FlightEnded } from '@tgcs/core/api/fly-extras.ts'
import type { FieldKey } from '../fly/inspector/fields.ts'
import type { OnBar } from './bar.ts'
import { showWindow } from './WindowHost.tsx'

export async function openAgain({ id, data }: OnBar): Promise<void> {
  const after = (start: string) => (id.startsWith(start) ? id.slice(start.length) : undefined)
  const tab = after('tab:'), status = after('graph:status ')
  if (tab !== undefined) (await import('../fly/TabWindow.tsx')).showTab(tab)
  else if (status !== undefined) (await import('../fly/status/index.tsx')).showGraph(status)
  else if (id.startsWith('graph:')) (await import('../fly/inspector/index.tsx')).showGraph(data as FieldKey)
  else if (id.startsWith('logbrowse ')) (await import('../logs/open.tsx')).browseLog(data as string, id)
  else if (id.startsWith('flight-summary ')) (await import('../fly/summary/index.tsx')).showSummary(data as FlightEnded)
  else showWindow(id)
}
