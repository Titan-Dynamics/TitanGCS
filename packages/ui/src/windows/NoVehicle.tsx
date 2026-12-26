import { EmptyState, LinkButton } from '../components/index.ts'
import { navigate } from '../shell/navigation.ts'
import { inBrowser } from '../stores/browser.ts'
import { useDisplay } from '../stores/display.ts'

/** this page is a window of its own, which has no screens to go to */
const ownWindow = typeof location !== 'undefined' && new URLSearchParams(location.search).has('view')
/**
 * What a window or a tab says while no vehicle is connected and it has nothing of one, in the middle of the room it has: one
 * for all of them, by the maintainer. It leads to the simulator where this computer has one: not in a browser, nor with
 * its screen turned off.
 */
export function NoVehicle() {
  const simulate = useDisplay().displaySimulation && !inBrowser && !ownWindow
  return (
    <EmptyState icon="plug" title="No data">
      {simulate ? <>Connect to a vehicle, or <LinkButton onClick={() => navigate('sitl')}>simulate</LinkButton></> : 'Connect to a vehicle'}
    </EmptyState>
  )
}
