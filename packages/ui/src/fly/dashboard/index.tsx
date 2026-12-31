import { resetTiles, writeTiles, type DashboardTile } from '@tgcs/core/dashboard/tiles.ts'
import { useMobile } from '../../stores/form.ts'
import { writeSetting } from '../../stores/index.ts'
import { useLook } from '../../theme/theme.ts'
import { resetDashboard, withGrid } from '../layout/model.ts'
import { presets } from '../layout/presets.ts'
import { keepLayout, layoutNow, useLayout } from '../layout/store.ts'
import { useKeptTiles } from './kept.ts'
import { Tiles } from './Tiles.tsx'

/** The Dashboard tab: the tiles that are kept, in the layout's columns and rows; on a phone and a tablet, which have none, by the room. */
export default function Dashboard() {
  const { tiles, setting, joined } = useKeptTiles(), touch = useMobile(), { grid } = useLayout()
  const save = (next: readonly DashboardTile[]) => writeSetting(setting, writeTiles(next))
  return (
    <Tiles
      tiles={tiles} save={save} grid={touch ? undefined : grid} onGrid={touch ? undefined : (g) => keepLayout(withGrid(layoutNow(), g))}
      onReset={() => {
        if (joined) writeSetting(setting, null)
        else save(resetTiles(useLook.getState().resetColors))
        if (!touch) keepLayout(resetDashboard(layoutNow(), presets.map((p) => p.layout)))
      }}
    />
  )
}
