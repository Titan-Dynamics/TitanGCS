/** TP ConfigFFT.cs. Its wording is the maintainer's: the terms ArduPilot has for these, and few words. */
import { Button, Card } from '../../../components/index.ts'
import { useMeta, writeParam } from '../../../params/index.ts'
import { useParam, useParams } from '../../../stores/index.ts'
import { appWindows } from '../../../windows/registry.ts'
import { showWindow } from '../../../windows/WindowHost.tsx'
import { ParamRow, SetupPage } from '../mandatory/parts.tsx'
import { Missing, NeedsReboot } from './parts.tsx'
import { whole } from './slots.ts'

const CLASHES = /(fast|raw).?imu|imu.?(fast|raw)/i
const GRAPHS = [
  ['fft', 'FFT', 'Frequency spectrum of a log.', 'Open'],
  ['spectrogram', 'Spectrogram', 'Frequencies over time, from a log.', 'Open'],
] as const

export default function Fft() {
  const params = useParams(), meta = useMeta(), logged = useParam('LOG_BITMASK')
  const bits = meta('LOG_BITMASK')?.bitmask?.all.filter((b) => CLASHES.test(b.name)).reduce((a, b) => a + 2 ** b.value, 0) ?? 0
  const mask = BigInt(Math.round(logged?.value ?? 0)), clash = mask & BigInt(bits)
  return (
    <SetupPage title="FFT Setup" about="Find vibration frequencies for the notch filters" width={1100}>
      <div className="opt-page col g12">
        {!params.has('INS_LOG_BAT_CNT') && <Missing>This firmware has no IMU batch sampling. Log raw IMU data instead.</Missing>}
        <div className="cards">
          {params.has('INS_LOG_BAT_CNT') && (
            <Card title="Batch sampling">
              <ParamRow title="Sensors" of="INS_LOG_BAT_MASK" />
              <ParamRow title="Sample count" of="INS_LOG_BAT_CNT" min={0} max={4096} step={32} />
              <ParamRow title="Options" of="INS_LOG_BAT_OPT" bits={{ 0: 'Sample at full rate' }} />
            </Card>
          )}
          {params.has('INS_LOG_BAT_CNT') && <Card title="Logging"><ParamRow title="Log bitmask" of="LOG_BITMASK" /></Card>}
          {clash !== 0n && whole(params, 'INS_LOG_BAT_MASK') !== 0 && (
            <Card title="Logging conflict">
              <p className="about yl">Fast or raw IMU logging conflicts with batch sampling.</p>
              <div className="fx"><Button onClick={() => void writeParam('LOG_BITMASK', Number(mask - clash))}>Disable</Button></div>
            </Card>
          )}
          {GRAPHS.filter(([id]) => appWindows.some((w) => w.id === id)).map(([id, title, text, press]) => (
            <Card key={id} title={title}><p className="about">{text}</p><div className="fx"><Button onClick={() => showWindow(id)}>{press}</Button></div></Card>
          ))}
        </div>
        <NeedsReboot names={(n) => n.startsWith('INS_LOG_BAT_')}>Applies on reboot.</NeedsReboot>
      </div>
    </SetupPage>
  )
}
