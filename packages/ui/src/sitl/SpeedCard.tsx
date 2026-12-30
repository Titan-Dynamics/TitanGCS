/** How fast what runs goes, changed as it flies. */
import { useState } from 'react'
import { Card, NumberField, Slider } from '../components/index.ts'
import { useSetting } from '../stores/index.ts'
import { useLinks, useParam } from '../stores/vehicles.ts'
import { setSpeed, simulated } from './run.ts'

export function SpeedCard() {
  const [max, setMax] = useSetting('SITL_MaxSpeed', 10)
  const vehicle = useLinks(() => simulated().flatMap((l) => l.vehicles)[0])
  const now = useParam('SIM_SPEEDUP', vehicle)?.value
  // until the vehicle has taken it: what it tells back is a moment behind
  const [dragged, setDragged] = useState<number>()
  const speed = dragged ?? now ?? 1
  return (
    <Card aria-label="Speed">
      <div className="fx g12">
        <span className="t2">Speed</span>
        {/* as wide as the longest, so that the slider stays where it is */}
        <span className="n" style={{ minWidth: 40, textAlign: 'right' }}>{+speed.toFixed(1)}x</span>
        <div className="grow">
          <Slider label="Simulation speed" min={1} max={max} step={0.5} disabled={vehicle === undefined || now === undefined} value={speed}
            onChange={(n) => { setDragged(n); void setSpeed(n) }} onCommit={(n) => void setSpeed(n).then(() => setDragged((d) => (d === n ? undefined : d)))} />
        </div>
        <NumberField aria-label="Max speed" data-tip="Max speed" onCard width={56} min={2} max={100} decimals={0} value={max} onChange={setMax} />
      </div>
    </Card>
  )
}
