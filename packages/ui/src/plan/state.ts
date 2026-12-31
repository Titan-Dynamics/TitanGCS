/** The bar's settings, TP's keys in the display's units, and the plan's home. */
import { create } from 'zustand'
import { fenceFrom, fenceAreas, type Fence } from '@tgcs/core/mission/fence-check.ts'
import { altModeOf } from '@tgcs/core/mission/items.ts'
import type { ExtraCommands } from '@tgcs/core/mission/commands.ts'
import type { LatLng } from '@tgcs/core/mission/geodesy.ts'
import type { MissionItem } from '@tgcs/core/mission/item.ts'
import { link, readField, readParam, readSetting, readUnits, useVehicles, writeSetting } from '../stores/index.ts'
import { onProfile } from '../stores/settings.ts'
import { editor, usePlanScreen, type PlanSettings } from './context.ts'
import { ground } from './ground.ts'

const rounded = (v: number) => Number(v.toFixed(2))
/** Changes some of the bar, for the plan and for the next start. Meters. */
export function setPlanSettings(change: Partial<PlanSettings>): void {
  const settings = { ...usePlanScreen.getState().settings, ...change }
  usePlanScreen.setState({ settings })
  const { wpRadius, defaultAlt, altMode, verifyHeight, spline } = settings
  editor.configure({ wpRadius, defaultAlt, altMode, verifyHeight, spline })
  const { alt, dist } = readUnits()
  if (change.wpRadius !== undefined) writeSetting('TXT_WPRad', rounded(wpRadius * dist.multiplier))
  if (change.loiterRadius !== undefined) writeSetting('TXT_loiterrad', rounded(settings.loiterRadius * dist.multiplier))
  if (change.defaultAlt !== undefined) writeSetting('TXT_DefaultAlt', rounded(defaultAlt * alt.multiplier))
  if (change.altWarning !== undefined) writeSetting('fpminaltwarning', rounded(settings.altWarning * alt.multiplier))
  if (change.altMode !== undefined) writeSetting('FPaltmode', altMode)
}
/** TP's PlannerExtraCommand and PlannerExtraCommandIDs: the user's own commands, as JSON. */
export function extraCommands(labels: string, ids: string): ExtraCommands | undefined {
  const read = (text: string): Record<string, unknown> => {
    try {
      const o: unknown = JSON.parse(text || '{}')
      return typeof o === 'object' && o !== null && !Array.isArray(o) ? (o as Record<string, unknown>) : {}
    } catch {
      return {}
    }
  }
  const names = Object.entries(read(labels)).filter((e): e is [string, string[]] => Array.isArray(e[1]) && e[1].every((l) => typeof l === 'string'))
  if (!names.length) return undefined
  return { labels: Object.fromEntries(names), ids: Object.fromEntries(Object.entries(read(ids)).filter((e): e is [string, number] => typeof e[1] === 'number')) }
}

/** setWPParams: meters, from the first of the names the vehicle has. */
export function radiiOf(param: (name: string) => number | undefined): { wpRadius?: number; loiterRadius?: number } {
  const cm = param('WPNAV_RADIUS')
  const wp = param('WP_RADIUS_M') ?? (cm === undefined ? param('WP_RADIUS') : cm / 100)
  const loiter = param('LOITER_RADIUS') ?? param('WP_LOITER_RAD')
  return { ...(wp !== undefined && { wpRadius: wp }), ...(loiter !== undefined && { loiterRadius: loiter }) }
}

/** What was set the last time. */
export function readKept(): void {
  const { alt, dist } = readUnits(), connected = useVehicles.getState().selected !== undefined
  const settings: PlanSettings = {
    ...usePlanScreen.getState().settings,
    // TP's designer has these, in whatever unit
    wpRadius: readSetting('TXT_WPRad', 30) / dist.multiplier, loiterRadius: readSetting('TXT_loiterrad', 45) / dist.multiplier,
    defaultAlt: readSetting('TXT_DefaultAlt', 100) / alt.multiplier, altWarning: readSetting('fpminaltwarning', 0) / alt.multiplier,
    altMode: altModeOf(readSetting('FPaltmode', 3)) ?? 3,
    ...(connected && radiiOf((name) => readParam(name)?.value)),
  }
  usePlanScreen.setState({ settings })
  const { wpRadius, defaultAlt, altMode } = settings
  editor.configure({ units: readUnits(), wpRadius, defaultAlt, altMode, extraCommands: extraCommands(readSetting('PlannerExtraCommand', ''), readSetting('PlannerExtraCommandIDs', '')) ?? { labels: {}, ids: {} } })
  // a mission that is drawn, and a vehicle, have their own
  if (editor.home && (connected || editor.items(0).length)) return
  const home = { lat: readSetting('TXT_homelat', 0), lng: readSetting('TXT_homelng', 0), alt: readSetting('TXT_homealt', 0) / alt.multiplier }
  const kept = home.lat !== 0 || home.lng !== 0 ? home : undefined
  if (kept || editor.home) editor.setHome(kept)
}
let started = false
/** Once, as the screen is first opened. */
export function startPlan(): void {
  if (started) return
  started = true
  usePlanScreen.setState({ ground: ground.fetch })
  editor.configure({ terrain: ground.at })
  readKept()
  onProfile(readKept)
  let kept = editor.home
  editor.onChange(() => {
    // a file loaded has its own altitude frame go on
    const mode = editor.settings.altMode
    if (mode !== usePlanScreen.getState().settings.altMode) setPlanSettings({ altMode: mode })
    if (editor.home === kept) return
    kept = editor.home
    writeSetting('TXT_homelat', kept?.lat ?? null)
    writeSetting('TXT_homelng', kept?.lng ?? null)
    writeSetting('TXT_homealt', kept ? rounded(kept.alt * readUnits().alt.multiplier) : null)
    // the FLY map shows it until the vehicle has a home of its own; nothing is sent
    const vehicle = useVehicles.getState().selected
    if (kept && vehicle !== undefined) link.call('plan.places', { vehicle, home: kept }).catch(console.error)
  })
}
/** Home where it was clicked, dragged or typed, at the ground's height. That may have to be downloaded, and home gets it then. */
export async function placeHome(p: LatLng): Promise<void> {
  const known = ground.at(p) !== undefined
  editor.placeHome(p)
  const placed = editor.home
  if (known || !placed) return
  const alt = (await ground.fetch([p]).catch(() => []))[0]
  if (alt !== undefined && editor.home === placed) editor.followHome({ ...placed, alt })
}

/** How the vehicle's fence is set, with the areas given. TP TerrainProfilePanel.cs, FlightPlanner.MapOverlay.cs. */
export function vehicleFence(items: readonly MissionItem[]): Fence {
  const has = (name: string) => readField<{ geofence?: boolean }>(name)?.geofence
  return fenceFrom((name) => readParam(name)?.value, has('sensors_present') ? has('sensors_enabled') === true : undefined, fenceAreas(items))
}

/** Where the pointer is: on the map, or along the terrain profile in meters. Each shows the other's. */
export const usePointer = create<{ at: LatLng | undefined; distance: number | undefined }>(() => ({ at: undefined, distance: undefined }))
