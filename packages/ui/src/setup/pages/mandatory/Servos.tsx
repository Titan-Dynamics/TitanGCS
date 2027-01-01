/** TP ConfigRadioOutput.cs. */
import { useEffect, useRef, useState } from 'react'
import { isReceived } from '@tgcs/core/setup/channels.ts'
import { center, findOffset, isMotorFunction, LEAST, MOST, mostOffset, spread, testPath, type ServoRange, type ServoTest } from '@tgcs/core/setup/servo-row.ts'
import { Beside, Button, Checkbox, IconButton, LinkButton, NumberField, Select, showError, showMessage, Slider, Table, Tr } from '../../../components/index.ts'
import { ParamCheck, ParamSelect, useParamValue } from '../../../params/index.ts'
import { link, useField, useParams, useSelectedKey, useSelectedVehicle } from '../../../stores/index.ts'
import { navigate } from '../../../shell/navigation.ts'
import { drive, LeftOver, tellDrive, useFunctions } from './outputs.tsx'
import { PulseBar, SetupPage, useArmed } from './parts.tsx'

const tests: ServoTest[] = ['Min', 'Trim', 'Max', 'Sweep']
const SETTING = 'ServoOutputTest_Borrowed'
export default function Servos() {
  const key = useSelectedKey() ?? '', v = useSelectedVehicle(), params = useParams(), armed = useArmed(), functions = useFunctions(SETTING)
  const count = (params.get('SERVO_32_ENABLE')?.value ?? 0) > 0 ? 32 : 16
  const [testing, setTesting] = useState<number>()
  const stop = () => void link.call('outputs.stop', { vehicle: key }).catch((e: unknown) => showError('Servo Output', e))
  const active = useRef(false)
  useEffect(() => { active.current = testing !== undefined })
  // an output doesn't go on moving once its page is left
  useEffect(() => () => { if (active.current) link.call('outputs.stop', { vehicle: key }).catch(() => undefined) }, [key])
  const start = async (servo: number, test: ServoTest, range: ServoRange) => {
    if (testing !== undefined) return
    if (armed) return void showMessage('Servo Output', 'Disarm the vehicle to test its outputs.')
    setTesting(servo)
    try {
      const end = await drive(key, v!.sysid, SETTING, functions, [{ servo, path: testPath(range, test) }], () => undefined)
      await tellDrive(end, 'output')
    } catch (e) { void showError('Servo Output', e) }
    setTesting(undefined)
  }
  const rows = Array.from({ length: count }, (_, i) => i + 1).filter((n) => params.has(`SERVO${n}_FUNCTION`) || params.has(`SERVO${n}_MIN`))
  return (
    <SetupPage title="Servo Output">
      <LeftOver setting={SETTING} testing={testing !== undefined} />
      <Table label="Servo outputs" fit columns="max-content minmax(138px,max-content) minmax(96px,max-content) max-content max-content max-content minmax(212px,1fr) max-content minmax(112px,max-content) max-content" heads={['#', 'Live value (µs)', 'Function', 'Rev', 'Min', 'Trim', '', 'Max', 'Equidistant', 'Test']}>
        {rows.map((n) => <Servo key={`${key}${n}`} n={n} f={functions.get(n) ?? 0} testing={testing === n} blocked={armed || (testing !== undefined && testing !== n)} onTest={(t, r) => void start(n, t, r)} onStop={stop} />)}
      </Table>
    </SetupPage>
  )
}
/** While it is tested, only Stop can be pressed in its row. */
function Servo({ n, f, testing, blocked, onTest, onStop }: { n: number; f: number; testing: boolean; blocked: boolean; onTest(t: ServoTest, r: ServoRange): void; onStop(): void }) {
  const now = useField(`ch${n}out`, 0), s = `SERVO${n}`
  const min = useParamValue(`${s}_MIN`, 250), trim = useParamValue(`${s}_TRIM`, 250), max = useParamValue(`${s}_MAX`, 250)
  const range = { min: min.value ?? 1100, trim: trim.value ?? 1500, max: max.value ?? 1900 }
  const [even, setEven] = useState(() => (findOffset(range) ?? 0) > 0)
  const [test, setTest] = useState<ServoTest>('Sweep')
  const offset = Math.trunc((range.max - range.min) / 2)
  const set = (r: ServoRange) => { for (const [p, v] of [[trim, r.trim], [min, r.min], [max, r.max]] as const) if (p.value !== v) void p.set(v) }
  const setTrim = (v: number) => set(even ? spread(v, offset) : { ...range, trim: v })
  const field = (p: typeof min, name: string, change: (v: number) => void, disabled = false) => <NumberField aria-label={`${name} of output ${n}`} value={p.value} min={LEAST} max={MOST} step={10} decimals={0} width={80} arrows disabled={testing || disabled || !p.param} onChange={change} />
  const by = (step: number) => <IconButton icon={step < 0 ? 'minus' : 'plus'} filled label={step < 0 ? 'Decrease' : 'Increase'} disabled={testing || !trim.param} onClick={() => setTrim(Math.min(MOST, Math.max(LEAST, range.trim + step)))} />
  const motor = isMotorFunction(f)
  return <Tr label={`Output ${n}`} off={f === 0} cells={[<span className="t3" key="n">{n}</span>, <><PulseBar value={now} label={`Output ${n} now`} marks={[range.min, range.max]} min={LEAST} max={MOST} /><span className="n" style={{ width: 34 }}>{isReceived(now) ? now : '–'}</span></>,
    <div key="f" style={{ flex: '1 1 auto', minWidth: 0, maxWidth: 220 }}><ParamSelect name={`${s}_FUNCTION`} label={`Function of output ${n}`} width="100%" disabled={testing} shown={testing ? f : undefined} /></div>, <ParamCheck key="r" name={`${s}_REVERSED`} label={`Reverse output ${n}`} disabled={testing} />,
    field(min, 'Min', (v) => void min.set(v), even), field(trim, 'Trim', setTrim),
    <>{by(-10)}<Slider label={`Trim of output ${n}, slider`} value={range.trim} min={LEAST} max={MOST} step={10} disabled={testing || !trim.param} onChange={setTrim} />{by(10)}</>, field(max, 'Max', (v) => void max.set(v), even),
    <><Checkbox checked={even} disabled={testing} label={`Equidistant, output ${n}`} tip="Keep Min and Max the same distance from Trim" onChange={(on) => { setEven(on); if (on) set(center(range)) }} />
      <Beside open={even}><NumberField aria-label={`Offset of output ${n}, µs`} value={offset} min={0} max={mostOffset(range.trim)} step={10} decimals={0} width={86} arrows disabled={testing} onChange={(v) => set(spread(range.trim, v))} /></Beside></>,
    motor ? <LinkButton onClick={() => navigate('setup', 'motors')}>Motor Setup</LinkButton> : <>
      <Select label={`Test of output ${n}`} width={92} value={test} disabled={testing} onChange={setTest} options={tests.map((t) => ({ value: t, label: t }))} />
      <Button variant={testing ? 'danger' : 'default'} disabled={blocked && !testing} style={{ minWidth: 70 }} aria-label={testing ? `Stop testing output ${n}` : `Test output ${n}`} onClick={() => testing ? onStop() : onTest(test, range)}>{testing ? 'Stop' : 'Test'}</Button></>]} />
}
