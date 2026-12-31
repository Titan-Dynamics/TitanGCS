import { useState } from 'react'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import { bearing, distance } from '@tgcs/core/mission/geodesy.ts'
import { ALT_MODES } from '@tgcs/core/mission/items.ts'
import { unitText } from '@tgcs/core/util/units.ts'
import { Button, IconButton, Select, Slide, toClipboard } from '../../components/index.ts'
import type { LngLat } from '../../map/index.ts'
import { useCanSend } from '../../shell/touch/sheets.tsx'
import { useTouchState, type Going } from '../../shell/touch/state.ts'
import { useField, useUnits, writeSetting } from '../../stores/index.ts'
import { isLevel } from '../../stores/vehicles.ts'
import { sendTo } from '../map/commands.tsx'

/** How far and which way it is from the vehicle; undefined before that has a position. */
function useAway(to: LngLat): { far: number; way: number } | undefined {
  const lat = useField('lat', 0), lng = useField('lng', 0)
  if (lat === 0 && lng === 0) return undefined
  const a = { lat, lng, alt: 0 }, b = { ...to, alt: 0 }
  return { far: distance(a, b), way: (bearing(a, b) + 360) % 360 }
}
const useDist = () => { const units = useUnits(); return (m: number) => unitText(units, 'dist', m) }

/** What is known of the point held, under the ring. */
export function RingInfo({ at }: { at: LngLat }) {
  const away = useAway(at), dist = useDist(), text = `${at.lat.toFixed(5)}  ${at.lng.toFixed(5)}`
  return (
    <section className="tpanel tinfo" aria-label="The point">
      <span className="col grow"><span className="h2">{away ? `${dist(away.far)} away, ${Math.round(away.way) % 360}°` : 'Point on the map'}</span><span className="t2 n">{text}</span></span>
      <Button size="large" onClick={() => toClipboard(`${at.lat.toFixed(7)}, ${at.lng.toFixed(7)}`)}>Copy</Button>
      <IconButton icon="x" label="Close" filled iconSize={22} onClick={() => useTouchState.setState({ ring: undefined })} />
    </section>
  )
}

const frames = ALT_MODES.map(({ mode, touch }) => ({ value: mode as number, label: touch }))
/** Go here before it is sent: how far, how high where the vehicle has a height, and the slide. */
export function GoingSheet({ v, going }: { v: VehicleInfo | undefined; going: Going }) {
  const away = useAway(going.at), dist = useDist(), { alt: unit } = useUnits(), speed = useField('groundspeed', 0), can = useCanSend(v)
  const [sending, setSending] = useState(false), level = isLevel(v)
  const shown = Math.round(going.alt * unit.multiplier)
  const set = (more: Partial<Going>) => useTouchState.setState({ going: { ...going, ...more } })
  const step = (by: number) => set({ alt: Math.max(by, shown + by) / unit.multiplier })
  const close = () => useTouchState.setState({ going: undefined })
  const send = async () => {
    if (!v) return
    setSending(true)
    if (!level) {
      writeSetting('guided_alt', String(shown))
      writeSetting('guided_alt_frame', going.frame)
    }
    const sent = await sendTo(v.key, going.at, going.alt, going.frame)
    setSending(false)
    if (sent) close()
  }
  return (
    <section className="tpanel tgoing" aria-label="Go here">
      <div className="fx g8"><span className="col grow"><span className="h1">Go here</span><span className="t2">{away && `${dist(away.far)}${speed > 1 ? `, about ${Math.round(away.far / speed)} s` : ''}. `}Drag the pin to adjust.</span></span><Button size="large" onClick={close}>Cancel</Button></div>
      {!level && <div className="fx g8"><IconButton icon="minus" label="Lower" filled iconSize={22} disabled={shown <= 10} onClick={() => step(-10)} /><span className="tnum n">{shown} {unit.name}</span><IconButton icon="plus" label="Higher" filled iconSize={22} onClick={() => step(10)} />
        <Select label="Altitude frame" value={going.frame} options={frames} onChange={(frame) => set({ frame })} /></div>}
      <Slide disabled={!can || sending} onSent={() => void send()}>Slide to go here</Slide>
    </section>
  )
}
