import type { SensorValues } from '@tgcs/core/state/sensors.ts'
import { EmptyState, Icon } from '../../components/index.ts'
import { useField, useSelectedKey } from '../../stores/index.ts'
import { sensorRows } from './sensors.ts'

const none: Pick<SensorValues, 'Value' | 'seen'> = { Value: 0, seen: false }
/** the marks of a sensor: in use and healthy, in use and not healthy, there but not in use */
const TINT = { ok: 'gn', bad: 'rd', off: 'yl', absent: '' } as const
/** What the vehicle says of its sensors, beside the checks. */
export function Sensors() {
  const enabled = useField('sensors_enabled', none), present = useField('sensors_present', none), health = useField('sensors_health', none)
  const key = useSelectedKey()
  return (
    <aside className="sensors" aria-label="Sensors">
      {!key || !present.seen ? <EmptyState icon="plug" title="Sensors">{key ? 'The vehicle has not reported its sensors yet.' : "Connect to see the vehicle's sensors."}</EmptyState> : (
        <table className="s12" aria-label="Sensors">
          <thead><tr className="s11 t2"><th scope="col"><span className="h3">Sensors</span></th><th scope="col">Enabled</th><th scope="col">Present</th><th scope="col">Healthy</th></tr></thead>
          <tbody>
            {sensorRows(enabled.Value, present.Value, health.Value).map((s) => (
              <tr key={s.name} className={s.state === 'absent' || s.state === 'off' ? 't3' : s.state === 'bad' ? 'rd' : ''}>
                <th scope="row" className={s.state === 'ok' || s.state === 'bad' ? 'b' : ''}>{s.name}</th>
                <td><Mark on={s.enabled} tint={TINT[s.state]} /></td>
                <td><Mark on={s.present} tint={TINT[s.state]} /></td>
                <td>{s.state === 'bad' ? <Icon name="warn" size={14} label="Not healthy" /> : <Mark on={s.present && s.healthy} none={!s.present} tint={TINT[s.state]} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </aside>
  )
}
const Mark = ({ on, none: unknown, tint }: { on: boolean; none?: boolean; tint: string }) => (on ? <Icon name="check" size={14} label="Yes" className={tint} /> : <span aria-label={unknown ? 'Not present' : 'No'}>–</span>)
