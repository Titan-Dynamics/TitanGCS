import { useEffect, type CSSProperties } from 'react'
import { Disc } from '../components/index.ts'
import { useSteady } from '../stores/steady.ts'
import { faceNorth } from './camera.ts'
import { useMap } from './MapView.tsx'
import { useLimited } from './quality.ts'
import { useMapMode } from './view-mode.ts'

/**
 * A compass whose needle points north as the map is turned; a press turns the map north up again, at the tilt it has. Not
 * while the camera goes with a vehicle, which turns it, and not there with Limited, which has it north up always.
 */
export function NorthButton() {
  const map = useMap()
  const [mode] = useMapMode(), limited = useLimited()
  const [bearing, setBearing] = useSteady(() => map.getBearing())
  useEffect(() => {
    const turn = () => { setBearing(map.getBearing()) }
    map.on('rotate', turn)
    return () => { map.off('rotate', turn) }
  }, [map, setBearing])
  if (limited) return null
  // the icon's needle points up and to the right as it is drawn
  return <Disc icon="compass" label="North up" className="north" style={{ '--turn': `${-bearing - 45}deg` } as CSSProperties} disabled={mode === 'chase' || mode === 'fpv'} onClick={() => faceNorth(map)} />
}
