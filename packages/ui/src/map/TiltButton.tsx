import { Disc } from '../components/index.ts'
import { useLimited } from './quality.ts'
import { useMapMode } from './view-mode.ts'

/** Swaps the map between 2D, seen from above, and 3D. The middle and the right button of the mouse tilt it too. Not there with Limited. */
export function TiltButton() {
  const [mode, setMode] = useMapMode(), limited = useLimited()
  const tilted = mode !== '2d'
  if (limited) return null
  return <Disc icon="cube" label="3D" pressed={tilted} className={tilted ? 'on' : ''} onClick={() => setMode(tilted ? '2d' : '3d')} />
}
