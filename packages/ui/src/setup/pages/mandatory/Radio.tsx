/** TP ConfigRadioInput.cs and its Layout. */
import { Fragment, useEffect, useRef, useState } from 'react'
import { MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'
import { CHANNELS, channelFunction, channelNames, isReceived, RadioCalibration, sticksOf, type Range } from '@tgcs/core/setup/channels.ts'
import { Button, Card, showError } from '../../../components/index.ts'
import { ParamCheck } from '../../../params/index.ts'
import { link, useParams, useSelectedKey } from '../../../stores/index.ts'
import { About, isRover, ParamRow, PulseBar, refusal, Said, SetupPage, Table, Tr, useArmed, useFirmware, useOptionName, usePulses } from './parts.tsx'

const CHECK = 'Check that the transmitter is on, and the receiver is bound and connected.', WATCHER = 'setup-radio'
/** the rate the channels come at while they are calibrated */
const RATE = 10
type Told = { tone: 'good' | 'caution' | 'bad'; text: string }
export default function Radio() {
  const key = useSelectedKey() ?? '', params = useParams(), firmware = useFirmware(), armed = useArmed(), name = useOptionName(), rover = isRover(firmware), copter = firmware === 'ArduCopter2'
  const shown = usePulses('in', CHANNELS)
  const cal = useRef(new RadioCalibration()), fast = useRef<number[]>([]), [, redraw] = useState(0), [saving, setSaving] = useState(0), [result, setResult] = useState<Told>(), pressed = useRef(0)
  const step = cal.current.step, pulses = step !== 'none' && fast.current.length > 0 ? fast.current : shown
  const calibrating = step !== 'none'
  // every message counts while it is calibrated, not only what the screen shows
  useEffect(() => {
    if (!calibrating) return
    const c = cal.current
    const off = link.on('watched', (m) => {
      if (m.key !== key || m.name !== 'RC_CHANNELS') return
      fast.current = Array.from({ length: CHANNELS }, (_, i) => Number(m.data[`chan${i + 1}_raw`] ?? 0))
      c.take(fast.current)
      redraw((n) => n + 1)
    })
    const failed = (e: unknown) => void showError('Radio Calibration', e)
    link.call('inspector.watch', { vehicle: key, names: ['RC_CHANNELS'], hz: 50, watcher: WATCHER }).catch(failed)
    link.call('rc.rate', { vehicle: key, hz: RATE }).catch(failed)
    return () => {
      off()
      fast.current = []
      link.call('inspector.watch', { vehicle: key, names: [], hz: 10, watcher: WATCHER }).catch(() => undefined)
      link.call('rc.rate', { vehicle: key, hz: null }).catch(() => undefined)
    }
  }, [calibrating, key])
  const set = (s: RadioCalibration['step']) => { cal.current.step = s; pressed.current = Date.now(); redraw((n) => n + 1) }
  // nothing is written before it is saved; what is being saved goes on
  useEffect(() => () => { if (cal.current.step === 'move' || cal.current.step === 'rest') { cal.current.step = 'none'; redraw((n) => n + 1) } }, [key])
  const sticks = sticksOf(params), isStick = (c: number) => Object.values(sticks).includes(c)
  const nameOf = (c: number) => channelFunction(params, c, rover, name), names = (list: number[]) => channelNames(params, list, nameOf)
  const reversedName = (c: number) => (params.has(`RC${c}_REV`) ? `RC${c}_REV` : `RC${c}_REVERSED`), isReversed = (c: number) => params.get(`RC${c}_REV`)?.value === -1 || (!params.has(`RC${c}_REV`) && params.get(`RC${c}_REVERSED`)?.value === 1)
  const rangeOf = (c: number): Range => { const v = (w: string) => params.get(`RC${c}_${w}`)?.value ?? 0; return cal.current.isFound(c) ? cal.current.rangeOf(c, pulses[c - 1]!) : { min: v('MIN'), trim: v('TRIM'), max: v('MAX') } }
  const all = Array.from({ length: CHANNELS }, (_, i) => i + 1), signal = isReceived(pulses[0]), received = all.filter((c) => isReceived(pulses[c - 1]))
  const save = async () => {
    const at = pulses, list = cal.current.writes(at)
    // a stick that isn't received any more has no rest to save
    const lost = all.filter((c) => cal.current.isFound(c) && !isReceived(at[c - 1]) && isStick(c))
    if (lost.length > 0) return setResult({ tone: 'bad', text: `No signal on ${names(lost)}. ${CHECK}` })
    set('save')
    const failed: number[] = [], saved: number[] = []
    for (const { channel, writes } of list) {
      setSaving(channel)
      try { ((await link.call('params.write', { vehicle: key, values: writes })).every((r) => r.ok) ? saved : failed).push(channel) } catch { failed.push(channel) }
    }
    const part = all.filter((c) => isStick(c) && !cal.current.wentAllTheWay(c)), still = received.filter((c) => !saved.includes(c)), done = `${saved.length} ${saved.length === 1 ? 'channel' : 'channels'} calibrated`
    setResult(failed.length > 0 ? { tone: 'bad', text: `The vehicle didn't take all of it: ${names(failed)}. Calibrate it again.` } : saved.length === 0 ? { tone: 'caution', text: 'Nothing moved, so nothing was saved.' }
      : part.length > 0 ? { tone: 'caution', text: `${done}, but not all the way: ${names(part)}. Calibrate again, with the sticks at their limits.` } : { tone: 'good', text: `${done}.${still.length > 0 ? ` Not moved, so left as before: ${names(still)}.` : ''}` })
    set('none')
  }
  const next = () => {
    // a double click is one press, not two steps
    if (Date.now() - pressed.current < 500) return
    if (step === 'none') { setResult(undefined); cal.current.start(); set('move') } else if (step === 'move') {
      if (isReceived(cal.current.min[0])) set('rest')
      else { set('none'); setResult({ tone: 'bad', text: `Nothing came on channel 1, so nothing was saved. ${CHECK}` }) }
    } else if (step === 'rest') void save()
  }
  const state = (): Told => {
    if (step === 'save') return { tone: 'good', text: `Channel ${saving}` }
    if (armed) return { tone: 'bad', text: 'Disarm the vehicle to calibrate.' }
    if (result && (step === 'none' || result.tone === 'bad')) return result
    if (!signal) return { tone: 'caution', text: `No signal. ${CHECK}` }
    if (step === 'move') { const left = received.filter((c) => !cal.current.wentAllTheWay(c)); return left.length > 0 ? { tone: 'caution', text: `Not at both ends yet: ${names(left)}.` } : { tone: 'good', text: 'Everything has gone from end to end.' } }
    if (step === 'rest') { const left = received.filter((c) => isStick(c) && !cal.current.isAtRest(c, pulses[c - 1]!, c === sticks.throttle && !rover, isReversed(c))); return left.length > 0 ? { tone: 'caution', text: `Not at rest yet: ${names(left)}.` } : { tone: 'good', text: 'The sticks are at rest.' } }
    return all.filter(isStick).every((c) => { const r = rangeOf(c); return r.min === 1100 && r.max === 1900 }) ? { tone: 'caution', text: 'Not calibrated yet.' } : { tone: 'good', text: 'Calibrated.' }
  }
  const now = state()
  // TP ShowStep
  const [title, text] = step === 'move' ? ['Move everything to its limits', 'Every stick, switch and dial, to both ends.']
    : step === 'rest' ? ['Center the sticks', rover ? 'The throttle too.' : 'Throttle all the way down.']
      : step === 'save' ? ['Saving', ''] : ['Calibrate Radio', 'Remove the props first. Turn on the transmitter, with the receiver connected.']
  const protocols = params.get('RC_PROTOCOLS')?.value
  const stick = (x: number, y: number) => <Stick key={`${x}${y}`} axes={[x, y].map((c) => ({ name: nameOf(c), value: pulses[c - 1] ?? 0, ...rangeOf(c), falls: isReversed(c) !== (c === sticks.pitch) }))} />
  return (
    <SetupPage title="Radio Calibration" about="Calibrate the transmitter's sticks and switches" width={1100}>
      {/* TP ConfigRadioInput.Layout.cs BuildPage: the sticks, and the calibration at their right; the channels; the binding */}
      <div className="radio-top">
        {stick(sticks.yaw, sticks.throttle)}{stick(sticks.roll, sticks.pitch)}
        <Card title={title} active={calibrating} aria-label="Calibrate Radio" className="radio-cal">
          {calibrating && <div className="steps" aria-hidden>{['move', 'rest', 'save'].map((s, i) => <i key={s} className={['move', 'rest', 'save'].indexOf(step) >= i ? 'on' : ''} />)}</div>}
          {text && <About>{text}</About>}
          <Said tone={now.tone}>{now.text}</Said>
          <div className="fx g8 foot"><Button variant="primary" busy={step === 'save'} disabled={armed || (step === 'rest' && !signal)} onClick={next}>{step === 'move' ? 'Done' : step === 'rest' ? 'Save' : step === 'save' ? 'Saving' : 'Calibrate Radio'}</Button>{(step === 'move' || step === 'rest') && <Button onClick={() => { setResult(undefined); set('none') }}>Cancel</Button>}</div>
        </Card>
      </div>
      <Table label="Channels" columns="30px minmax(110px,1fr) minmax(220px,3fr) 52px 52px 52px 64px" least={620} heads={['#', 'Function', 'Position', 'Min', 'Trim', 'Max', 'Reverse']}>
        {all.map((c) => {
          const there = isReceived(pulses[c - 1]), r = rangeOf(c), found = cal.current.isFound(c), value = (v: number) => <span className={found ? 'cy n' : ''}>{v > 0 ? Math.round(v) : ''}</span>
          return <Tr key={c} label={`Channel ${c}`} off={!there} cells={[<span className="t3" key="n">{c}</span>, <b key="f">{nameOf(c) || <span className="t3">None</span>}</b>, <Fragment key="b"><span className="n pulse">{there ? pulses[c - 1] : ''}</span><PulseBar thick value={pulses[c - 1]!} label={`Channel ${c} position`} marks={there ? [r.min, r.trim, r.max] : []} flipped={isReversed(c)} text={there ? '' : 'No signal'} /></Fragment>, value(r.min), value(r.trim), value(r.max),
            copter && isStick(c) ? '' : <ParamCheck key="r" name={reversedName(c)} label={`Reverse channel ${c}`} {...(params.has(`RC${c}_REV`) && { on: -1, off: 1 })} />]} />
        })}
      </Table>
      {(protocols === undefined || (protocols & 33) !== 0) && <Bind vehicle={key} disabled={armed || calibrating} />}
      {params.has('ELEVON_MIXING') && <Card title="Elevon Config"><ParamRow title="Elevon mixing" of="ELEVON_MIXING" tick /><ParamRow title="Reverse the mixing" of="ELEVON_REVERSE" tick /><ParamRow title="Reverse elevon channel 1" of="ELEVON_CH1_REV" tick /><ParamRow title="Reverse elevon channel 2" of="ELEVON_CH2_REV" tick /></Card>}
      {copter && <About>A copter&apos;s sticks can&apos;t be reversed here: that would make it uncontrollable. Reverse them in the transmitter.</About>}
    </SetupPage>
  )
}
interface Axis extends Range { name: string; value: number; falls: boolean }
/** The two arrows before an axis' name: up and down, or left and right. TP RCStickControl DrawName. */
const Ways = ({ across }: { across?: boolean }) => (
  <svg className="ways" viewBox="0 0 14 14" aria-hidden>{across ? <path d="M5 3.5L1.5 7 5 10.5zM9 3.5L12.5 7 9 10.5z" /> : <path d="M3.5 5L7 1.5 10.5 5zM3.5 9L7 12.5 10.5 9z" />}</svg>
)
/**
 * TP RCStickControl: a stick as a card: a dot where it is, in the box of how far it goes; over it the axis that goes up and down
 * with its pulse, and under it the one that goes across.
 */
export function Stick({ axes }: { axes: Axis[] }) {
  const at = (v: number, falls: boolean) => { const f = (Math.max(800, Math.min(2200, v)) - 800) / 1400; return 100 * (falls ? 1 - f : f) }
  const [x, y] = axes as [Axis, Axis], there = isReceived(x.value) && isReceived(y.value)
  const box = { x: Math.min(at(x.min, x.falls), at(x.max, x.falls)), y: 100 - Math.max(at(y.min, y.falls), at(y.max, y.falls)), w: Math.abs(at(x.max, x.falls) - at(x.min, x.falls)), h: Math.abs(at(y.max, y.falls) - at(y.min, y.falls)) }
  const name = (a: Axis, across?: boolean) => <div className="axis"><Ways {...(across && { across })} /><b className="el">{a.name}</b><span className="n t2">{isReceived(a.value) ? Math.round(a.value) : ''}</span></div>
  return (
    <section className="card stick-card" aria-label={`${y.name}, ${x.name}`}>
      {name(y)}
      <svg className="stick" viewBox="0 0 100 100" role="img" aria-label={`${x.name} ${there ? Math.round(x.value) : 'no signal'}, ${y.name} ${there ? Math.round(y.value) : 'no signal'}`}>
        {x.max > 0 && y.max > 0 && <rect className="range" x={box.x} y={box.y} width={box.w} height={box.h} />}
        <path d="M50 1V99M1 50H99" stroke="var(--sep)" strokeWidth={0.8} />
        {there ? <><circle className="ring" cx={at(x.value, x.falls)} cy={100 - at(y.value, y.falls)} r={6.4} /><circle cx={at(x.value, x.falls)} cy={100 - at(y.value, y.falls)} r={5} fill="var(--cy)" /></> : <text x={50} y={53} textAnchor="middle" fontSize={8} fill="var(--t2)">No signal</text>}
      </svg>
      {name(x, true)}
    </section>
  )
}
function Bind({ vehicle, disabled }: { vehicle: string; disabled: boolean }) {
  const [busy, setBusy] = useState(false), [said, setSaid] = useState<Told>()
  const bind = async (mode: number) => {
    setBusy(true)
    setSaid(undefined)
    try {
      const r = await link.call('vehicle.command', { vehicle, command: MAV_CMD.START_RX_PAIR, params: [0, mode], requireAck: true })
      setSaid(r.outcome === 'accepted' ? { tone: 'good', text: 'Put the transmitter in bind mode. Receiver is waiting' } : { tone: 'bad', text: `Error binding: ${refusal(r) ?? ''}` })
    } catch (e) { void showError('Spektrum Bind', e) }
    setBusy(false)
  }
  // TP BuildPage _bind: one line, the three at its right
  return (
    <Card className="radio-bind" aria-label="Bind a Spektrum receiver">
      <div className="fx g8"><b className="grow">Bind a Spektrum receiver</b>{['DSM2', 'DSMX', 'DSMX8'].map((t, i) => <Button key={t} aria-label={`Bind ${t}`} disabled={disabled || busy} onClick={() => void bind(i)}>{t}</Button>)}</div>
      {said && <Said tone={said.tone}>{said.text}</Said>}
    </Card>
  )
}
