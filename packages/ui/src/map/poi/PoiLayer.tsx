import { poiInk } from '@tgcs/core/poi/poi.ts'
import { useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react'
import { Button, Dialog, Field, Labeled, Menu, type MenuEntry } from '../../components/index.ts'
import { ask } from '../../components/dialogs.tsx'
import { useSetting } from '../../stores/index.ts'
import { CoordFields } from '../CoordFields.tsx'
import { coordSystem, coordText } from '../coords.ts'
import { MapMarker } from '../layers.tsx'
import type { LngLat } from '../MapView.tsx'
import { hex, parseColor, readColor } from '@tgcs/core/theme/color.ts'
import { css, useToken } from '../../theme/tokens.ts'
import { addPoi, changePoi, clearPois, deletePoi, exportPois, hasPois, importPois, usePois, type Poi } from './store.ts'

/** One without a color of its own is in the theme's, as a color field takes it. */
const useAccent = () => hex(parseColor(useToken('map.poi'))!.rgb)
/** The colors a point is offered, by their names, after the theme's own: a press each. Any other is the last one's, to choose. */
const offered = ['Red', 'OrangeRed', 'DarkOrange', 'Gold', 'Yellow', 'LimeGreen', 'Green', 'Turquoise', 'DeepSkyBlue', 'RoyalBlue', 'BlueViolet', 'Magenta', 'HotPink', 'White', 'Silver', 'Black']
  .map((name) => ({ name: name.replace(/([a-z])([A-Z])/g, '$1 $2'), color: hex(readColor(name)!) }))
const same = (a: string, b: string): boolean => a.toUpperCase() === b.toUpperCase()
/** The coordinate system POIs are in: the map's, until another is chosen for them. */
function useSystem() {
  const [map] = useSetting('Map2D_CoordinateSystem', 'GEO'), [own, set] = useSetting('POI_CoordinateSystem', '')
  return [coordSystem(own || map), set] as const
}
/** Asks for a point's name, color and position. `empty`: the position is to be typed, and `poi` has only where the map was pressed. */
function PoiDialog({ title, poi, empty = false, onAnswer }: { title: string; poi: Poi; empty?: boolean; onAnswer(p: Poi | null): void }) {
  const accent = useAccent()
  const [name, setName] = useState(poi.name)
  const [color, setColor] = useState(poi.color ?? accent)
  const [at, setAt] = useState<LngLat | undefined>(empty ? undefined : { lat: poi.lat, lng: poi.lng })
  const [system, setSystem] = useSystem()
  const ok = useRef<HTMLButtonElement>(null)
  const done = () => {
    if (!at) return
    // one left in the accent stays in it, whatever the theme is later
    const picked = color.toUpperCase() === (poi.color ?? accent).toUpperCase() ? poi.color : color.toUpperCase()
    onAnswer({ lat: at.lat, lng: at.lng, name, color: picked })
  }
  // Enter in a field is OK, once the field has taken what was typed, and where it could
  const enter = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement) || e.target.type !== 'text' || e.currentTarget.querySelector('[aria-invalid="true"]')) return
    setTimeout(() => ok.current?.click())
  }
  return (
    <Dialog title={title} width={380} onClose={() => onAnswer(null)} footer={<><Button ref={ok} variant="primary" disabled={!at} onClick={done}>OK</Button><Button onClick={() => onAnswer(null)}>Cancel</Button></>}>
      <div className="col g10" onKeyDown={enter}>
        <Labeled label="Name"><Field value={name} onChange={setName} data-autofocus={!empty || undefined} onCard placeholder="POI" /></Labeled>
        <CoordFields at={at} near={poi} system={system} onSystem={setSystem} onChange={setAt} first={empty} />
        <Labeled label="Color">
          <div className="poi-colors" role="radiogroup" aria-label="Color">
            {[{ name: 'Default', color: accent }, ...offered].map((o) => (
              <button key={o.name} type="button" role="radio" aria-checked={same(o.color, color)} aria-label={o.name} data-tip={o.name} className="poi-color" style={{ background: o.color }} onClick={() => setColor(o.color)} />
            ))}
            {/* any other: the system's own way to choose one, which shows it when it is none of those */}
            <input type="color" aria-label="Other color" data-tip="Other" className="poi-color" data-on={[accent, ...offered.map((o) => o.color)].some((c) => same(c, color)) ? undefined : true} value={color} onChange={(e) => setColor(e.target.value)} />
          </div>
        </Labeled>
      </div>
    </Dialog>
  )
}
/** `empty`: its position is typed, and `at` is only where the map was pressed. */
export async function insertPoi(at: LngLat, empty = false): Promise<void> {
  // one of the grid's colors, any of them, by the maintainer: points made one after another are told apart
  const poi: Poi = { lat: at.lat, lng: at.lng, name: '', color: offered[Math.floor(Math.random() * offered.length)]!.color }
  const p = await ask<Poi | null>((answer) => <PoiDialog title="Add POI" poi={poi} empty={empty} onAnswer={answer} />)
  if (p) addPoi(p)
}
async function editPoi(index: number, poi: Poi): Promise<void> {
  const p = await ask<Poi | null>((answer) => <PoiDialog title="Edit POI" poi={poi} onAnswer={answer} />)
  if (p) changePoi(index, { ...p, cot: poi.cot })
}
/** TP PoiMenu.Fill: for the menus of both maps. */
export const poiMenu = (at: LngLat): MenuEntry => ({
  label: 'POI', items: [
    // TP's says Insert here; Add here by the maintainer
    { label: 'Add here', onSelect: () => void insertPoi(at) },
    { label: 'Add by coords', onSelect: () => void insertPoi(at, true) },
    { label: 'Import', onSelect: () => void importPois() },
    { label: 'Export', disabled: !hasPois(), onSelect: () => void exportPois() },
    { label: 'Clear all', disabled: !hasPois(), onSelect: () => void clearPois() },
  ],
})

/** The points of interest. Each can be dragged, and has a menu of its own; `first` is what that has before Edit and Delete. */
export function PoiLayer({ first }: { first?: { label: string; run(p: Poi): void } }) {
  const pois = usePois(), color = useAccent(), [system] = useSystem()
  const [menu, setMenu] = useState<{ x: number; y: number; index: number }>()
  const open = menu && pois[menu.index]
  return (
    <>
      {pois.map((p, index) => (
        <MapMarker key={`${p.lat},${p.lng},${p.name}`} at={p} draggable anchor="left" onDrop={(at) => changePoi(index, { ...p, lat: at.lat, lng: at.lng })}>
          <div className="wpm poi" style={{ marginLeft: -9 }} data-tip={`${p.name}\n${coordText(p, system) ?? coordText(p, 'GEO')}`} role="img" aria-label={`POI ${p.name}`}
            onDoubleClick={(e) => e.stopPropagation()}
            onContextMenu={(e: MouseEvent) => {
              e.preventDefault()
              e.stopPropagation()
              setMenu({ x: e.clientX, y: e.clientY, index })
            }}><i style={{ '--color': p.color ?? css('map.poi'), '--ink': poiInk(p.color ?? color) } as CSSProperties} />{p.name}</div>
        </MapMarker>
      ))}
      {menu && open && (
        <Menu anchor={menu} label={open.name} onClose={() => setMenu(undefined)} entries={[
          ...(first ? [{ label: first.label, onSelect: () => first.run(open) }] : []),
          { label: 'Edit', onSelect: () => void editPoi(menu.index, open) },
          // ours, as TAK's Send of a marker: it is told to TAK while Share CoT to TAK is on, and taken back when unchecked
          { label: 'Share as CoT', checked: open.cot === true, onSelect: () => changePoi(menu.index, { ...open, cot: !open.cot }) },
          { label: 'Delete', onSelect: () => deletePoi(menu.index) },
        ]} />
      )}
    </>
  )
}
