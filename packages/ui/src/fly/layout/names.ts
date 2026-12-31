/** What the panels are called, and which there are. */
import { valueOf } from '@tgcs/core/dashboard/values.ts'
import type { IconName } from '../../components/index.ts'
import { byId } from '../pages.tsx'
import { tabIcons } from '../tabs.tsx'
import { HUD, isTile, MAP, tabIn, TABS, UNDER, type Layout } from './model.ts'

export function panelName(l: Layout, panel: string): string {
  if (panel === MAP) return 'Map'
  if (panel === HUD) return 'HUD and video'
  if (panel === TABS) return 'Tabs'
  if (panel === UNDER) return 'Map tabs'
  if (isTile(panel)) { const tile = l.tiles[panel]; return tile ? tile.label || (valueOf(tile.value)?.label ?? tile.value) : 'Value' }
  const id = tabIn(panel)
  return (id && byId.get(id)?.label) || 'Panel'
}
export function panelIcon(panel: string): IconName {
  if (panel === MAP) return 'plan'
  if (panel === HUD) return 'video'
  if (panel === TABS || panel === UNDER) return 'folder'
  if (isTile(panel)) return 'chart'
  return tabIcons[tabIn(panel) ?? ''] ?? 'plug'
}
