/** The FLY screen's layout as it is kept, and what goes on while it is edited. */
import { useCallback, useMemo } from 'react'
import { create } from 'zustand'
import { readSetting, useSetting, writeSetting } from '../../stores/settings.ts'
import { asNamed, HUD, MAP, readLayout, split, swapPanels, TABS, UNDER, writeLayout, type Layout } from './model.ts'
import { classic } from './presets.ts'

/** Ours: the layout there is, and the ones a person has given a name. */
export const LAYOUT = 'FlightData_Layout', LAYOUTS = 'FlightData_Layouts'

/** As it was before there were layouts: the two columns, with the bars and the swap as they were left. */
function before(): Layout {
  const px = (id: string, of: 'a' | 'b', more = 0) => { const size = readSetting(`split_${id}`, 0); return size > 0 && { px: { of, size: size + more } } }
  const { share: _, ...columns } = split('across', { ...split('down', HUD, TABS), ...px('SubMainLeft', 'a') }, { ...split('down', MAP, UNDER), ...px('MapBottom', 'b', 32) })
  const moved = px('MainH', 'a'), layout: Layout = { ...classic, dock: { ...columns, ...(moved || { share: 0.475 }) } }
  return readSetting('HudSwap', false) ? swapPanels(layout, HUD, MAP) : layout
}
export const layoutNow = (): Layout => readLayout(readSetting(LAYOUT, '')) ?? before()
export function useLayout(): Layout {
  const [text] = useSetting(LAYOUT, ''), [swapped] = useSetting('HudSwap', false)
  return useMemo(() => (void swapped, readLayout(text) ?? before()), [text, swapped])
}

interface Editing { on: boolean; /** the layout as it was last left here: the setting can for a moment be an earlier one again, as main says each change back */ now?: Layout | undefined; /** what Undo goes back to, the newest last, and what Redo goes on to */ past: readonly Layout[]; future: readonly Layout[] }
export const useEditing = create<Editing>(() => ({ on: false, past: [], future: [] }))
/** each start has its own Undo */
export const edit = (on: boolean): void => useEditing.setState({ on, now: on ? layoutNow() : undefined, past: [], future: [] })
const MOST = 100

/** Keeps a layout at once, as every change of one is: there is nothing to save. */
export function keepLayout(next: Layout): void {
  const was = useEditing.getState().now ?? layoutNow(), text = writeLayout(next)
  if (text === writeLayout(was)) return
  if (useEditing.getState().on) useEditing.setState((s) => ({ now: next, past: [...s.past, was].slice(-MOST), future: [] }))
  writeSetting(LAYOUT, text)
}
function step(from: 'past' | 'future', to: 'past' | 'future'): void {
  const s = useEditing.getState(), next = s[from].at(-1)
  if (!next) return
  useEditing.setState({ now: next, [from]: s[from].slice(0, -1), [to]: [...s[to], s.now ?? layoutNow()] })
  writeSetting(LAYOUT, writeLayout(next))
}
export const undo = (): void => step('past', 'future')
export const redo = (): void => step('future', 'past')

export interface Named { name: string; layout: Layout }
export function readNamed(text: string): Named[] {
  let list: unknown
  try { list = JSON.parse(text) } catch { return [] }
  return (Array.isArray(list) ? list : []).flatMap((one: { name?: unknown; layout?: unknown } | null) => {
    const layout = readLayout(one?.layout)
    return layout && typeof one?.name === 'string' && one.name ? [{ name: one.name, layout }] : []
  })
}
export const writeNamed = (list: readonly Named[]): string => JSON.stringify(list.map(({ name, layout }) => ({ name, layout: JSON.parse(writeLayout(layout)) as unknown })))
/** The person's own layouts, and what changes them. One of a name that is there takes its place. */
export function useNamed() {
  const [text, set] = useSetting(LAYOUTS, ''), list = useMemo(() => readNamed(text), [text])
  return {
    list,
    save: useCallback((name: string, layout: Layout) => {
      const at = list.findIndex((n) => n.name === name), one = { name, layout: asNamed(layout) }
      set(writeNamed(at < 0 ? [...list, one] : list.with(at, one)))
    }, [list, set]),
    rename: useCallback((from: string, to: string) => set(writeNamed(list.filter((n) => n.name !== to || n.name === from).map((n) => (n.name === from ? { ...n, name: to } : n)))), [list, set]),
    remove: useCallback((name: string) => set(writeNamed(list.filter((n) => n.name !== name))), [list, set]),
  }
}
