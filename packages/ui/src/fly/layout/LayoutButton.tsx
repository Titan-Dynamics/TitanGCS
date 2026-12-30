import { useState } from 'react'
import { cx, IconButton, Menu } from '../../components/index.ts'
import { useNavigation } from '../../shell/navigation.ts'
import { useLinger } from '../../theme/motion.ts'
import { sameShape } from './model.ts'
import { presets } from './presets.ts'
import { edit, keepLayout, useEditing, useLayout, useNamed } from './store.ts'

/** how long it is there after its screen is left, to fade out, in ms: motion.normal, and a little more */
const LEAVES = 320
/** Starts and ends editing the FLY screen's layout, in the top bar while that screen is open. The right button changes to another layout without it. */
export function LayoutButton() {
  const on = useEditing((s) => s.on), here = useNavigation((s) => s.screen === 'fly'), layout = useLayout(), { list } = useNamed()
  const [menu, setMenu] = useState<{ x: number; y: number }>(), there = useLinger(here, LEAVES)
  if (!there) return null
  const to = ({ label, name, layout: l }: { label?: string; name?: string; layout: typeof layout }) => ({ label: label ?? name!, checked: sameShape(layout, l), onSelect: () => keepLayout(l) })
  const label = on ? 'Done with the layout' : 'Edit layout'
  return (
    <>
      <IconButton icon="layout" label={label} iconSize={22} pressed={on} className={cx('layout-edit', here && 'on')} inert={!here} onClick={() => edit(!on)} onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY }) }} />
      {here && menu && <Menu anchor={menu} label="Layouts" entries={[...presets.map(to), ...(list.length ? ['divider' as const, ...list.map(to)] : [])]} onClose={() => setMenu(undefined)} />}
    </>
  )
}
