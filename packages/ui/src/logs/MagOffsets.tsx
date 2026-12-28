/** Compass offsets worked out from a flight. TP MagCalib.cs ProcessLog, under Mag Offsets from Log. */
import { useState } from 'react'
import type { MagOffsets as Found } from '@tgcs/core/api/services-logs.ts'
import { Button, KeyValue, working } from '../components/index.ts'
import { services } from '../stores/index.ts'
import { chooseLog, fileName } from './open.tsx'

const three = (v: readonly number[] | null, d = 1) => (v ? v.map((x) => x.toFixed(d)).join(', ') : 'not in the log')
export default function MagOffsets() {
  const [found, setFound] = useState<{ name: string; list: Found[] }>()
  const run = async () => {
    const path = await chooseLog('Mag Offsets from Log')
    if (!path) return
    const list = await working('Mag Offsets from Log', (w) => services.call('logs.magOffsets', { path }, w))
    if (list) setFound({ name: fileName(path), list })
  }
  return (
    <div className="col g12">
      <span className="t2">Works out each compass’s offsets from the readings of a flight that turned through all directions. Nothing is written to a vehicle.</span>
      {found && <span className="b">{found.name}</span>}
      {found?.list.length === 0 && <span className="yl">The log has too few compass readings.</span>}
      {found?.list.map((m) => (
        <section key={m.compass} className="tile col g4 s12" aria-label={m.compass} style={{ userSelect: 'text' }}>
          <span className="b">{m.compass} <span className="t3">{m.points.toLocaleString()} readings, {m.error.toFixed(1)} off on average</span></span>
          <KeyValue name="New offsets" value={three(m.offsets)} />
          <KeyValue name="Offsets in the log" value={three(m.old)} />
          <KeyValue name="Diagonals" value={three(m.diagonals, 3)} />
          <KeyValue name="Off-diagonals" value={three(m.offDiagonals, 3)} />
        </section>
      ))}
      <div><Button variant="primary" onClick={() => void run()}>Pick a Log</Button></div>
    </div>
  )
}
