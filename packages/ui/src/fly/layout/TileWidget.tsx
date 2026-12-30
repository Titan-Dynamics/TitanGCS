import '../dashboard/dashboard.css'
import { useCallback, useMemo } from 'react'
import type { DashboardTile } from '@tgcs/core/dashboard/tiles.ts'
import { plannerUnits } from '@tgcs/core/dashboard/units.ts'
import { useUnits } from '../../stores/index.ts'
import { useLook } from '../../theme/theme.ts'
import { useAmount } from '../../theme/tokens.ts'
import { BESIDE, measure, widthOf } from '../dashboard/arrange.ts'
import { useCustomNames, useFont, useLive } from '../dashboard/live.ts'
import { useTheme } from '../dashboard/look.ts'
import { Tile } from '../dashboard/Tile.tsx'
import type { Size } from './model.ts'

/** One value on the FLY screen: a tile of the dashboard, as large as its panel. */
export function TileWidget({ tile, size: { w, h }, onChange }: { tile: DashboardTile; size: Size; onChange(tile: DashboardTile): void }) {
  const units = useUnits(), planner = useMemo(() => plannerUnits(units), [units]), theme = useTheme(), live = useLive(), customNames = useCustomNames()
  const font = useFont(), layout = useLook((s) => s.tile), largest = useAmount('dashboard.numberMax')
  const sizes = useMemo(() => (void font, measure([{ left: 0, top: 0, right: w, bottom: h }], widthOf, { most: largest, ...(layout.trend === 'beside' && { trend: BESIDE.width }) })), [w, h, font, theme, largest, layout.trend])
  const setUnit = useCallback((_: number, unit: string) => onChange({ ...tile, unit }), [tile, onChange])
  return <div className="dash"><Tile at={0} tile={tile} left={0} top={0} width={w} height={h} {...{ sizes, theme, layout, planner, customNames, live }} lifted={false} onUnit={setUnit} /></div>
}
