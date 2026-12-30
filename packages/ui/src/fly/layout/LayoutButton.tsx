import { useState } from 'react'
import { Chip, Menu } from '../../components/index.ts'
import { useNavigation } from '../../shell/navigation.ts'
import { Icon } from '../../theme/Icon.tsx'
import { sameShape } from './model.ts'
import { presets } from './presets.ts'
import { edit, keepLayout, useEditing, useLayout, useNamed } from './store.ts'

/** Starts and ends editing the FLY screen's layout, in the top bar while that screen is open. The right button changes to another layout without it. */
export function LayoutButton() {
  const on = useEditing((s) => s.on), here = useNavigation((s) => s.screen === 'fly'), layout = useLayout(), { list } = useNamed()
  const [menu, setMenu] = useState<{ x: number; y: number }>()
  if (!here) return null
  const to = ({ label, name, layout: l }: { label?: string; name?: string; layout: typeof layout }) => ({ label: label ?? name!, checked: sameShape(layout, l), onSelect: () => keepLayout(l) })
  const label = on ? 'Done with the layout' : 'Edit layout'
  return (
    <>
      <Chip className="layout-edit" aria-label={label} data-tip={label} aria-pressed={on} style={{ padding: '0 9px' }} onClick={() => edit(!on)} onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY }) }}><Icon name="layout" /></Chip>
      {menu && <Menu anchor={menu} label="Layouts" entries={[...presets.map(to), ...(list.length ? ['divider' as const, ...list.map(to)] : [])]} onClose={() => setMenu(undefined)} />}
    </>
  )
}
