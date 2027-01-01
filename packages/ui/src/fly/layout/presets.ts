/** The layouts there are to start from. Each is made anew: a person's own starts as a copy of one. */
import { defaults, tileOf, type DashboardTile } from '@tgcs/core/dashboard/tiles.ts'
import { changeTo, DASHBOARD, gridSize, HUD, leaf, leastFloating, MAP, split, TABS, UNDER, type Float, type Layout } from './model.ts'

export interface Preset { id: string; label: string; tip: string; layout: Layout }
/** A preset in place of the layout there is. One without columns and rows has the person's own. */
export const presetFor = ({ layout }: Preset, now: Layout): Layout => changeTo(layout, now, !layout.grid)

/** Titan Planner's two columns: the HUD over the tabs, and the map over those under it. TP FlightData.cs */
const column = split('down', HUD, TABS), side = split('down', MAP, UNDER)
const HUD_SIDE = 0.5
const float = (panel: string, ax: Float['ax'], ay: Float['ay'], x: number, y: number, w: number, h: number): Float => ({ panel, ax, ay, x, y, w, h })
const tile = (value: string): DashboardTile => ({ ...(defaults.find((t) => t.value === value) ?? tileOf(value)) })

/** clear of the map's own controls at its top left, and of its credit */
const UNDER_CONTROLS = 56, OVER_CREDIT = 28
/** the HUD and video where it floats over the whole map, and in Widgets four fifths of that */
const VIDEO = { w: 640, h: 480 }, SMALLER = { w: 512, h: 384 }

const values = ['alt', 'groundspeed', 'airspeed', 'verticalspeed', 'battery_voltage', 'DistToHome'], TILE = { w: 124, h: 68, gap: 8 }
const at = (i: number) => Math.round((i - (values.length - 1) / 2) * (TILE.w + TILE.gap))

const row = { columns: 8, rows: 1 }
export const classic: Layout = { dock: split('across', column, side, HUD_SIDE), floats: [], tiles: {} }
export const presets: readonly Preset[] = [
  { id: 'classic', label: 'Classic', tip: 'HUD and tabs on the left, map on the right', layout: classic },
  { id: 'mirrored', label: 'Switched', tip: 'Map on the left, HUD and tabs on the right', layout: { dock: split('across', side, column, 1 - HUD_SIDE), floats: [], tiles: {} } },
  { id: 'bar', label: 'Cockpit', tip: 'HUD, tabs and map, over a row of dashboard tiles', layout: {
    dock: { dir: 'down', a: split('across', split('down', MAP, TABS), HUD, 0.4), b: { panel: DASHBOARD }, px: { of: 'b', size: gridSize(row).h } }, floats: [], tiles: {}, grid: row,
  } },
  // by the maintainer: the map alone, and no tabs under it; and so Full HUD
  { id: 'map', label: 'Full map', tip: 'Map everywhere, with the HUD and the dashboard floating over it', layout: {
    dock: leaf(MAP), tiles: {}, grid: { columns: 5, rows: 3 }, floats: [float(DASHBOARD, 1, 1, 8, 8, 620, 204), float(HUD, -1, 1, 8, 8, VIDEO.w, VIDEO.h)],
  } },
  { id: 'widgets', label: 'Widgets', tip: 'Map everywhere, with single values floating over it', layout: {
    dock: leaf(MAP), tiles: Object.fromEntries(values.map((v, i) => [`tile:${i + 1}`, tile(v)])),
    floats: [float(HUD, -1, -1, 12, UNDER_CONTROLS, SMALLER.w, SMALLER.h), ...values.map((_, i) => float(`tile:${i + 1}`, 0, 1, at(i), OVER_CREDIT, TILE.w, TILE.h))],
  } },
  { id: 'video', label: 'Full HUD', tip: 'HUD and video everywhere, with the map floating over it', layout: {
    dock: leaf(HUD), tiles: {}, floats: [float(MAP, 1, 1, 8, 8, leastFloating(MAP).w, leastFloating(MAP).h)],
  } },
  { id: 'columns', label: 'Three columns', tip: 'HUD and dashboard, map, and tabs', layout: {
    dock: split('across', split('down', HUD, DASHBOARD), split('across', MAP, TABS, 0.62), 0.3), floats: [], tiles: {}, grid: { columns: 3, rows: 5 },
  } },
]
