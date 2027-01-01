import { useState } from 'react'
import { cx, IconButton, Menu } from '../../components/index.ts'
import { useNavigation } from '../../shell/navigation.ts'
import { useLinger } from '../../theme/motion.ts'
import { changeTo, sameShape, type Layout } from './model.ts'
import { presetFor, presets } from './presets.ts'
import { edit, keepLayout, useEditing, useLayout, useNamed } from './store.ts'

/** how long it is there after its screen is left, to fade out, in ms: motion.normal, and a little more */
const LEAVES = 320
/** Starts and ends editing the FLY screen's layout, in the top bar while that screen is open. The right button changes to another layout without it. `onPress`: either button. */
export function LayoutButton({ onPress }: { onPress(): void }) {
  const on = useEditing((s) => s.on), here = useNavigation((s) => s.screen === 'fly'), layout = useLayout(), { list } = useNamed()
  const [menu, setMenu] = useState<{ x: number; y: number }>(), there = useLinger(here, LEAVES)
  if (!there) return null
  const to = (label: string, l: Layout) => ({ label, checked: sameShape(layout, l), onSelect: () => keepLayout(l) })
  const label = on ? 'Done with the layout' : 'Edit layout'
  return (
    <>
      <IconButton icon="layout" label={label} iconSize={20} pressed={on} className={cx('bare layout-edit', here && 'on')} inert={!here} onClick={() => { onPress(); edit(!on) }} onContextMenu={(e) => { e.preventDefault(); onPress(); setMenu({ x: e.clientX, y: e.clientY }) }} />
      {here && menu && <Menu anchor={menu} label="Layouts" entries={[...presets.map((p) => to(p.label, presetFor(p, layout))), ...(list.length ? ['divider' as const, ...list.map((n) => to(n.name, changeTo(n.layout, layout, false)))] : [])]} onClose={() => setMenu(undefined)} />}
    </>
  )
}
