/** A strip of the FLY screen's tabs, with its menus. TP ThemedTabStrip and FlightData.cs ShowStripMenu. */
import { useState, type MouseEvent } from 'react'
import { Menu, Tabs, type MenuEntry } from '../components/index.ts'
import { can } from '../stores/browser.ts'
import { desktop, writeSetting } from '../stores/index.ts'
import { keys } from './open-tab.ts'
import { byId, own } from './pages.tsx'
import type { Sides } from './tab-arrangement.ts'

// a plugin's tab is drawn by the main window alone
const popOut = (id: string) => void (own.has(id) && desktop.call('window.popOut', { view: `fly:${id}`, title: byId.get(id)!.label, width: 620, height: 520 }).catch(console.error))

export function Strip({ side, mine, others, removed, value, onKeep, onChange, onOpen, label }: {
  side: keyof Sides; mine: readonly string[]
  /** the other strip's; undefined in a layout with this one alone */
  others: readonly string[] | undefined
  /** in neither */
  removed: readonly string[]
  value: string | undefined
  onKeep(mine: string[], others?: string[]): void
  onChange(id: string): void
  /** opens a tab in either strip: one dragged to the other opens there, as TP's InsertTab(index, page, open: true) */
  onOpen(side: keyof Sides, id: string): void
  label: string
}) {
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; entries: MenuEntry[] }>()
  const other = side === 'hud' ? 'map' : 'hud', without = (id: string) => mine.filter((n) => n !== id)
  const add = removed.map((n) => ({
    label: byId.get(n)!.label,
    onSelect: () => {
      onKeep([...mine, n])
      onOpen(side, n)
    },
  }))
  // TP ThemedTabStrip.TabDropped and MoveTab: in this strip to its new place, or to the other's, opened there
  const drop = (id: string, strip: string, at: number) => {
    if (strip === side) {
      const from = mine.indexOf(id)
      return onKeep(without(id).toSpliced(at > from ? at - 1 : at, 0, id))
    }
    if (!others) return
    onKeep(without(id), others.toSpliced(Math.min(at, others.length), 0, id))
    onOpen(other, id)
  }
  const move = (id: string, by: number) => onKeep(without(id).toSpliced(mine.indexOf(id) + by, 0, id))
  const reset: MenuEntry = { label: 'Reset Tabs', onSelect: () => { for (const k of Object.values(keys)) writeSetting(k, null) } }
  const hint: MenuEntry = { label: 'Drag a tab to move it between the left and right strips', disabled: true }
  const show = (e: MouseEvent, entries: MenuEntry[]) => {
    e.preventDefault()
    e.stopPropagation()
    setMenu({ at: { x: e.clientX, y: e.clientY }, entries })
  }
  return (
    <div className="fly-strip" onContextMenu={(e) => show(e, others ? [reset, hint] : [reset])}>
      <Tabs tabs={mine.map((id) => ({ id, label: byId.get(id)!.label }))} value={value} onChange={onChange} label={label} add={add}
        drag={{ group: 'fly', strip: side, onDrop: drop }}
        onTabContextMenu={(id, e) => show(e, [
          // the only way to it, by the maintainer: a double press on a tab did it too, as TP's does, and came by mistake
          ...(can.windows ? [{ label: 'Pop Out', icon: 'pop' as const, disabled: !own.has(id), onSelect: () => popOut(id) }] : []),
          ...(others ? [{ label: side === 'hud' ? 'Move Under the Map' : 'Move Under the HUD', onSelect: () => onKeep(without(id), [...others, id]) }] : []),
          { label: 'Move Left', disabled: mine[0] === id, onSelect: () => move(id, -1) },
          { label: 'Move Right', disabled: mine.at(-1) === id, onSelect: () => move(id, 1) },
          'divider',
          { label: 'Remove', onSelect: () => onKeep(without(id)) },
          reset,
        ])} />
      {menu && <Menu entries={menu.entries} anchor={menu.at} label={label} onClose={() => setMenu(undefined)} />}
    </div>
  )
}
