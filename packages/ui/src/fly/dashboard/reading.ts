/** What a tile shows of its value's reading, outside React: to render it, and to tell whether a new reading changes any of it. */
import { barPart, levelOf, type DashboardTile, type TileLevel } from '@tgcs/core/dashboard/tiles.ts'
import { NONE, type DashboardUnit, type PlannerUnits } from '@tgcs/core/dashboard/units.ts'
import { baseOf, decimalsIn, fieldOf, isMeasure, unitFor, valueOf, valueText, type DashboardValue } from '@tgcs/core/dashboard/values.ts'

/** What a tile is of, whatever the reading. `field`: the state's, which it reads, while there is one. */
export interface TileValue { value: DashboardValue | undefined; field: string | undefined; unit: DashboardUnit | undefined; measure: boolean }
export function tileValue(tile: DashboardTile, customNames: ReadonlyMap<string, string>, planner: PlannerUnits): TileValue {
  const value = valueOf(tile.value)
  return { value, field: value && fieldOf(value.name, customNames), unit: value && unitFor(value, tile.unit, planner), measure: value !== undefined && isMeasure(value) }
}

/** `reading`: in the base unit; `level`: past a level while the vehicle's data comes (`live`); `part`: of its bar, -1 for none. */
export interface TileShows { reading: number; text: string; level: TileLevel; part: number }
/** What a tile shows for the state's reading `raw` (0 where the state has none). */
export function tileShows(tile: DashboardTile, of: TileValue, raw: unknown, planner: PlannerUnits, live: boolean): TileShows {
  const { value, field, unit, measure } = of
  const reading = value && field !== undefined ? baseOf(value, raw, planner) : NaN
  const text = !value || field === undefined ? NONE : value.text ? (typeof raw === 'string' && raw) || NONE : valueText(value, reading, unit, tile.decimals >= 0 ? tile.decimals : decimalsIn(value, unit))
  return { reading, text, level: live && measure ? levelOf(tile, reading) : 'normal', part: measure ? barPart(tile, reading) : -1 }
}
/**
 * What is drawn of it: the text, the level, and the bar and the arc to a thousandth of their length, under a pixel on any tile. Two
 * readings with the same are drawn the same, and the tile does not render for the second.
 */
export const shownKey = (s: TileShows): string => `${s.text}\n${s.level}\n${s.part.toFixed(3)}`
