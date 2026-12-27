import './linkstats.css'
import { useLinkList } from '../../stores/index.ts'
import LinkStats from '../../windows/linkstats.tsx'
import { NoVehicle } from '../../windows/NoVehicle.tsx'

/** What the Link Stats window shows, as a tab too, by the maintainer (F-120): TP has the window alone. */
export default function LinkStatsTab() {
  return useLinkList().length === 0 ? <NoVehicle /> : <div className="link-stats-tab"><LinkStats /></div>
}
