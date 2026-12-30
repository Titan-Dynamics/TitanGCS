/** The 3D map's settings, under TP's keys. TP Map3DSettings.cs. */
import { useMemo } from 'react'
import { hex, readColor } from '@tgcs/core/theme/color.ts'
import type { Tokens } from '@tgcs/core/theme/index.ts'
import { readSetting, useSettingsFrom, writeSetting } from '../stores/settings.ts'
import { standard } from '../theme/builtin.ts'
import { useToken, useTokens } from '../theme/tokens.ts'

/** TP's, without its Cloud Density (map/cloud-setting.ts), and but for `hud`: by the maintainer the HUD is over the view from the vehicle until it is turned off, where TP has it off */
export const defaults = { scale: 1, fov: 60, stlPath: '', smooth: true, hud: true }
type Map3DSettings = typeof defaults & ModelColors
export const keys: Record<keyof typeof defaults, string> = {
  scale: 'map3d_mav_scale', fov: 'map3d_fov', stlPath: 'map3d_plane_stl_path', smooth: 'map3d_smooth_movement', hud: 'map3d_hud_overlay',
}
/**
 * The vehicles' two colors (map/models/vehicles.ts): a model's parts in the first, its details in the second. As .NET's
 * Color.ToArgb writes them. Unset, each is the theme's: `map.vehicle.primary` and `map.vehicle.secondary` in its theme.json are
 * the one place they are given, and what is changed there shows at once.
 */
export const COLOR = 'map3d_mav_color'
export const COLOR2 = 'map3d_mav_color_secondary'
/** the tokens a theme gives them */
const TOKENS = { primary: 'map.vehicle.primary', secondary: 'map.vehicle.secondary' } as const
export interface ModelColors { primary: string; secondary: string }
/** The model file that is chosen is a GLB, which is drawn in its own colors: the two above are not used. */
export const hasOwnColors = (path: string): boolean => /\.glb$/i.test(path)
/** what two of them were called before, read where the one of today is not set */
const older = { scale: 'map3d_plane_scale', color: 'map3d_plane_color' }
/** every setting of these, for a reset: without the older ones what was set under those would come back */
export const allKeys: readonly string[] = [...Object.values(keys), COLOR, COLOR2, ...Object.values(older)]

/** .NET's Color.ToArgb: a signed number */
export const toArgb = (hex: string): number => (0xff000000 | parseInt(hex.slice(1), 16)) | 0
export const fromArgb = (n: number): string => `#${((n >>> 0) & 0xffffff).toString(16).padStart(6, '0').toUpperCase()}`
const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v))

/** A theme's colors for the vehicles, as #RRGGBB: those of the standard theme where it has none that can be read. */
export function themeColors(tokens: Tokens): ModelColors {
  const of = (name: string) => hex(readColor(String(tokens[name])) ?? readColor(String(standard.dark[name]))!)
  return { primary: of(TOKENS.primary), secondary: of(TOKENS.secondary) }
}
/** Each as it was set, or the theme's in use where it was not. */
export function modelColors(tokens: Tokens = useTokens.getState().all): ModelColors {
  const theme = themeColors(tokens)
  return {
    primary: fromArgb(readSetting(COLOR, readSetting(older.color, toArgb(theme.primary)))),
    secondary: fromArgb(readSetting(COLOR2, toArgb(theme.secondary))),
  }
}
/** As a theme is chosen: what was picked is let go, so both are the theme's, until one is picked again. */
export function takeThemeColors(): void {
  for (const key of [COLOR, COLOR2, older.color]) writeSetting(key, null)
}

function readMap3D(): Map3DSettings {
  const s = { ...defaults } as Record<string, unknown>
  for (const [name, key] of Object.entries(keys)) {
    const old = name === 'scale' ? older.scale : undefined
    const fallback = defaults[name as keyof typeof defaults]
    const value = readSetting(key, old ? readSetting(old, fallback) : fallback)
    s[name] = typeof value === 'number' && !Number.isFinite(value) ? fallback : value
  }
  const all = { ...(s as typeof defaults), ...modelColors() }
  all.fov = clamp(all.fov, 10, 150)
  return all
}
/** Read again when one of them changes, and when the theme does */
export function useMap3D(): Map3DSettings {
  const raw = useSettingsFrom('map3d_')
  const primary = useToken(TOKENS.primary), secondary = useToken(TOKENS.secondary)
  return useMemo(readMap3D, [raw, primary, secondary])
}
