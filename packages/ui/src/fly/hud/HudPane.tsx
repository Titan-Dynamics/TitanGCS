import { useForm } from '../../stores/form.ts'
import { useMemo, useRef, useState } from 'react'
import type { VehicleKey } from '@tgcs/core/api/link.ts'
import { fieldInfo, itemList } from '@tgcs/core/state/field-info.ts'
import { unitMultiplier } from '@tgcs/core/util/units.ts'
import { Checkbox, Dialog, Field, Menu, prompt, type MenuEntry } from '../../components/index.ts'
import { defaultHudOptions, type HudOptions } from '../../hud/index.ts'
import { hudKey, useDrawn, type Listen } from '../../hud/drawn.ts'
import { vignetteShade } from '../../hud/recon/index.ts'
import { targetShown } from '../../hud/titan/rules.ts'
import { useLook } from '../../theme/theme.ts'
import { useTokens } from '../../theme/tokens.ts'
import { desktop, fastRef, useField, useLinks, useParams, useSelectedKey, useSelectedVehicle, useSetting, useSettingsFrom, useUnits, writeSetting } from '../../stores/index.ts'
import { onFields, readFields } from '../../stores/vehicles.ts'
import { useScreenShown } from '../../shell/shown.ts'
import { HudBackground, useHudVideo } from '../../video/HudBackground.tsx'
import { OVERLAY } from '../../video/store.ts'
import { pluginMenu, usePluginHud } from '../../plugins/parts.tsx'
import { GpsDetails } from '../../shell/Gps.tsx'
import { showWindow } from '../../windows/WindowHost.tsx'
import { hudData, itemText } from './data.ts'
import { hudItems, ITEMS, TITAN_WIND } from './items.ts'
import { hudView, hudViews, isAltGround, STYLE, TEXT, textSizes, VIGNETTE, type HudChoices } from './views.ts'

const ITEM = 'hud1_useritem_'
const ALT = 'groundColorToolStripMenuItem'
/**
 * Tells of each change of the vehicles' state, and of each new fast state of this one, which is looked for once a frame: the
 * same as the HUD rendered for before, when it did so for each of them.
 */
const changesOf = (vehicle: VehicleKey | undefined): Listen => (changed) => {
  const off = onFields(changed)
  if (vehicle === undefined) return off
  const fast = fastRef(vehicle)
  let seen = fast.current
  let frame = requestAnimationFrame(function look() {
    frame = requestAnimationFrame(look)
    if (fast.current === seen) return
    seen = fast.current
    changed()
  })
  return () => {
    off()
    cancelAnimationFrame(frame)
  }
}
const noFields: Readonly<Record<string, unknown>> = {}

/** What the HUD shows now, with the settings that go into it. `clear`: without the horizon, for over a picture. */
/** The setting for the HUD's easing between reports, in every style: on until it is turned off. Ours */
export const SMOOTH = 'HUD_SmoothMovement'
/**
 * `clear`: with nothing of its own behind the marks: a video's picture or the map shows through. `live`: it is in sight, and
 * follows the vehicle; it renders again only for a change that is drawn (hudKey). Out of sight it waits, and is current again
 * with the render that brings it back.
 */
export function useHud(clear = false, live = true) {
  const vehicle = useSelectedVehicle()
  const linkState = useLinks((s) => (vehicle ? s.links[vehicle.linkId]?.state : undefined))
  const connected = linkState === 'open' || linkState === 'playback'
  // TP keeps the state of a vehicle whose port closed, and its HUD goes on drawing it (CurrentState.connected false)
  const lost = linkState === 'closed'
  const params = useParams()
  const units = useUnits()
  const aspect = useAspect()
  // a phone has both right beside it
  const phone = useForm((s) => s.form === 'phone')
  const items = useSettingsFrom(ITEM)
  const [warnVolts] = useSetting('speechbatteryvolt', 0)
  const [warnPercent] = useSetting('speechbatterypercent', 0)
  const [cellCount] = useSetting('HUD_batterycellcount', 4)
  const [showCells] = useSetting('HUD_showbatterycell', false)
  // on until it is turned off, by the maintainer
  const [vignette] = useSetting(VIGNETTE, true)
  const [styleName] = useSetting(STYLE, '')
  const view = hudView(styleName, useLook((s) => s.hud))
  const [ground] = useSetting(ALT, '')
  const brown = isAltGround(view, ground === '' ? undefined : ground.toLowerCase() === 'true')
  // its colors
  const tokens = useTokens((s) => s.all)
  const [textName] = useSetting(TEXT, 'Medium')
  const [color] = useSetting('hudcolor', '')
  const [hiddenItems] = useSetting(ITEMS, '')
  const [titanWind] = useSetting(TITAN_WIND, false)
  const parts = useMemo(() => hudItems(view, hiddenItems, titanWind), [view, hiddenItems, titanWind])

  // ARMED shows for 8 s from when this window saw it arm, in sight or not
  const armed = useField<unknown>('armed') === true
  const armedAt = useRef<number>(undefined)
  const wasArmed = useRef(armed)
  if (wasArmed.current !== armed) {
    wasArmed.current = armed
    armedAt.current = armed ? Date.now() : undefined
  }

  const chosen = useMemo(() => Object.entries(items).map(([k, label]) => ({ name: k.slice(ITEM.length), label })), [items])
  const key = vehicle?.key, at = armedAt.current
  const listen = useMemo(() => changesOf(key), [key])
  const data = useDrawn(() => {
    const state = key === undefined ? noFields : readFields(key), fast = key === undefined ? undefined : fastRef(key).current
    return hudData(state, fast, params, units, {
      warnVolts, warnPercent, cells: showCells ? cellCount : 0, plane: vehicle?.firmware === 'ArduPlane',
      items: chosen.map(({ name, label }) => ({ name, label, value: itemText(name, state[name], unitMultiplier(units, fieldInfo[name]?.unit ?? '')) })),
    }, connected || lost, at)
  }, hudKey, listen, live)
  // gone about at the target, and back only clear of it
  const target = useRef(true)
  target.current = targetShown(target.current, data.wpDist / units.dist.multiplier, data.wpRadius)
  const atTarget = !target.current
  const shown = useMemo(() => ({ ...data, lost, atTarget }), [data, lost, atTarget])
  const choices = useMemo<HudChoices>(() => ({ textSize: textSizes.find((s) => s.label === textName)?.id ?? 'medium', altGround: brown, vignette, color }), [textName, brown, vignette, color])
  const options = useMemo<HudOptions>(() => {
    const own = view.options(choices)
    return { ...defaultHudOptions, ...(clear && { background: 'none' as const }), ...own, hide: new Set([...(own.hide ?? []), ...parts.hide, ...(phone ? ['battery', 'link'] as const : [])]) }
  }, [view, choices, clear, tokens, parts, phone])
  return { data: shown, options, aspect, showCells, view, choices, itemsMenu: parts.menu }
}

/**
 * The HUD of the selected vehicle with its right-click menu; a double click opens it in a window of its own. `onSwap` is left
 * out where there is no map to swap it with. `overlay`: the marks alone, over the 3D map. It rests while its screen is not in sight.
 */
export function HudPane({ onSwap, popOut = false, overlay = false }: { onSwap?: () => void; popOut?: boolean; overlay?: boolean }) {
  const live = useScreenShown()
  const video = useHudVideo() && !overlay
  const { data, options, aspect, showCells, view, choices, itemsMenu } = useHud(overlay || video, live)
  const [marks] = useSetting(OVERLAY, true)
  // ours: the HUD eased between the vehicle's reports, as its model on the map is, until it is turned off
  const [smooth] = useSetting(SMOOTH, true)
  const [menu, setMenu] = useState<{ x: number; y: number }>()
  const [picking, setPicking] = useState(false)
  const [gps, setGps] = useState<Element>()
  const vehicle = useSelectedKey()

  const plugins = usePluginHud(options)

  const { View } = view
  // Over the map its shade is not in its picture, which keeps clear of the map's controls, but over all of the map (fly.css)
  if (overlay) return (
    <>
      {plugins.options.vignette && <div className="hud-shade" style={{ background: vignetteShade() }} />}
      <View data={data} options={plugins.options.vignette ? { ...plugins.options, vignette: false } : plugins.options} onPaint={plugins.onPaint} smooth={smooth} of={vehicle} paused={!live} />
    </>
  )

  // TP's, in its order: contextMenuStripHud
  const entries: MenuEntry[] = [
    { label: 'HUD Style', items: hudViews.map((v) => ({ label: v.label, checked: view === v, onSelect: () => writeSetting(STYLE, v.label) })) },
    ...(view.menu?.(choices) ?? []),
    { label: 'Aspect Ratio', items: aspects.map((a) => ({ label: a.label, checked: aspect === a.id, onSelect: () => setAspect(a.id) })) },
    ...itemsMenu,
    { label: 'User Items', onSelect: () => setPicking(true) },
    ...(onSwap ? [{ label: 'Swap With Map', onSelect: onSwap }] : []),
    ...(view.oneGround ? [] : [{ label: 'Alt Ground Color', checked: choices.altGround, onSelect: () => writeSetting(ALT, !choices.altGround) }]),
    { label: 'Battery Cell Voltage', checked: showCells, onSelect: () => { void toggleCells(showCells) } },
    { label: 'Smooth movement', checked: smooth, onSelect: () => writeSetting(SMOOTH, !smooth) },
    ...pluginMenu('hudMenu'),
  ]
  return (
    <>
      <HudBackground free={aspect === 'free'} />
      <View data={data} options={plugins.options} onPaint={plugins.onPaint} hidden={video && !marks} smooth={smooth} of={vehicle} paused={!live}
        onZone={(zone, at) => {
          if (plugins.onZone(zone)) return
          // Snipes' GPS marks say what each receiver has
          if (zone === 'gps1' || zone === 'gps2') setGps(at)
          else showWindow(zone === 'vibe' ? 'vibration' : zone)
        }}
        onContextMenu={(e) => {
          e.preventDefault()
          setMenu({ x: e.clientX, y: e.clientY })
        }}
        {...(!popOut && { onDoubleClick: popOutHud })} />
      {menu && <Menu entries={entries} anchor={menu} label="HUD" onClose={() => setMenu(undefined)} />}
      {gps && vehicle !== undefined && <GpsDetails vehicle={vehicle} anchor={gps} inject={!popOut} onClose={() => setGps(undefined)} />}
      {picking && <UserItems onClose={() => setPicking(false)} />}
    </>
  )
}

const popOutHud = () => void desktop.call('window.popOut', { view: 'hud', title: 'HUD', width: 640, height: 400 }).catch(console.error)

export type Aspect = '4:3' | '16:9' | 'free'
const aspects: { id: Aspect; label: string }[] = [{ id: '4:3', label: '4:3' }, { id: '16:9', label: '16:9' }, { id: 'free', label: 'Freeform' }]
const aspectOf = (wide: boolean, free: boolean): Aspect => (free ? 'free' : wide ? '16:9' : '4:3')
/** TP starts at 4:3. A new install of this planner starts freeform, sized at 16:9 of its side until the bar is moved (the maintainer's layout). */
export function useAspect(): Aspect {
  const [wide] = useSetting('HUD_SixteenXNine', true)
  const [free] = useSetting('HUD_Freeform', true)
  return aspectOf(wide, free)
}
function setAspect(a: Aspect): void {
  if (a !== 'free') writeSetting('HUD_SixteenXNine', a === '16:9')
  writeSetting('HUD_Freeform', a === 'free')
}

async function toggleCells(shown: boolean): Promise<void> {
  if (shown) return writeSetting('HUD_showbatterycell', false)
  const text = await prompt({
    title: 'Battery Cell Count', label: 'Cell Count', value: '4', action: 'Show Cell Voltage',
    check: (t) => (/^\s*[1-9]\d?\s*$/.test(t) ? undefined : 'This must be a number of cells'),
  })
  if (text === null) return
  writeSetting('HUD_batterycellcount', Number(text))
  writeSetting('HUD_showbatterycell', true)
}

/** TP's User Items: any value of the vehicle's state on the HUD, with a text before it. */
function UserItems({ onClose }: { onClose(): void }) {
  const chosen = useSettingsFrom(ITEM)
  const [search, setSearch] = useState('')
  const names = useMemo(() => itemList(true), [])
  const wanted = search.trim().toLowerCase()
  const shown = names.filter((n) => !wanted || n.toLowerCase().includes(wanted) || (fieldInfo[n]?.text ?? '').toLowerCase().includes(wanted))
  const toggle = async (name: string, on: boolean) => {
    if (!on) return writeSetting(ITEM + name, null)
    const label = await prompt({ title: 'Hud Header', label: 'Please enter your item prefix', value: `${name}: `, action: 'Add' })
    if (label !== null) writeSetting(ITEM + name, label)
  }
  return (
    <Dialog title="User Items" subtitle="Shown on the HUD" width={640} onClose={onClose}>
      <div className="col g10">
        <Field value={search} onChange={setSearch} icon="search" placeholder="Search values" clearable autoFocus aria-label="Search values" />
        <div className="scroll" style={{ height: 380, display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(190px,1fr))', gap: '4px 12px', alignContent: 'start' }}>
          {shown.map((n) => <Checkbox key={n} checked={ITEM + n in chosen} onChange={(on) => { void toggle(n, on) }}>{n}</Checkbox>)}
        </div>
      </div>
    </Dialog>
  )
}
export const HudPopOut = () => <HudPane popOut />
