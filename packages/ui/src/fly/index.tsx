import './fly.css'
import { useEffect } from 'react'
import { preload } from '../components/lazy.ts'
import { useShortcut } from '../shell/shortcuts.ts'
import { useMobile } from '../stores/form.ts'
import { FlyCanvas } from './layout/Canvas.tsx'
import { useGroups } from './layout/groups.ts'
import { useLayout } from './layout/store.ts'
import { flyTabs } from './tabs.tsx'
import { TouchFly } from './touch/TouchFly.tsx'

export default function Fly() {
  return useMobile() ? <TouchFly /> : <DesktopFly />
}
/** The panels where the person's layout has them (layout/model.ts), which starts as Titan Planner's two columns. */
function DesktopFly() {
  const layout = useLayout(), groups = useGroups(layout)
  useEffect(() => { preload(flyTabs.map((t) => t.View)) }, [])
  // those under the HUD, or those of the one strip there is
  const side = groups.one && !groups.tabs.hud.length ? 'map' : 'hud'
  useTabKeys(groups.tabs[side], (id) => groups.setOpen(side, id))
  return <div className="body"><FlyCanvas layout={layout} groups={groups} /></div>
}

/** Ctrl+1 to Ctrl+0 open the first ten tabs. */
function useTabKeys(ids: readonly string[], open: (id: string) => void): void {
  const go = (n: number) => { if (ids[n] !== undefined) open(ids[n]) }
  useShortcut('Ctrl+1', 'Open the 1st FLY tab', () => go(0))
  useShortcut('Ctrl+2', 'Open the 2nd FLY tab', () => go(1))
  useShortcut('Ctrl+3', 'Open the 3rd FLY tab', () => go(2))
  useShortcut('Ctrl+4', 'Open the 4th FLY tab', () => go(3))
  useShortcut('Ctrl+5', 'Open the 5th FLY tab', () => go(4))
  useShortcut('Ctrl+6', 'Open the 6th FLY tab', () => go(5))
  useShortcut('Ctrl+7', 'Open the 7th FLY tab', () => go(6))
  useShortcut('Ctrl+8', 'Open the 8th FLY tab', () => go(7))
  useShortcut('Ctrl+9', 'Open the 9th FLY tab', () => go(8))
  useShortcut('Ctrl+0', 'Open the 10th FLY tab', () => go(9))
}
