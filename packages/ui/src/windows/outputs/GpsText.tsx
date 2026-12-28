import type { OutputState } from '@tgcs/core/api/outputs.ts'
import { unitText } from '@tgcs/core/util/units.ts'
import { useUnits } from '../../stores/index.ts'

export function GpsText({ gps }: { gps: OutputState['gps'] }) {
  const units = useUnits()
  return gps ? <span className="n s14 sel-text">{gps.lat.toFixed(7)}, {gps.lng.toFixed(7)}, {unitText(units, 'alt', gps.alt, 1)}</span> : <span className="t3">None yet</span>
}
