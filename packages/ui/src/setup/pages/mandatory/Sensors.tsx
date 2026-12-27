/**
 * Sensor Calibration, by the maintainer in place of TP's two pages (ConfigAccelerometerCalibration.cs, ConfigHWCompass2.cs): the
 * accelerometer's, and the compasses' under it. Beside each name, in red, that it is still to be calibrated.
 */
import { accelNeeded } from '@tgcs/core/setup/accel-cal.ts'
import { compassNeeded } from '@tgcs/core/setup/compass-list.ts'
import { useParams } from '../../../stores/index.ts'
import { AccelCalibration } from './Accel.tsx'
import { CompassCalibration } from './Compass.tsx'
import { SetupPage } from './parts.tsx'

const Needed = () => <span className="rd" style={{ marginLeft: 10, fontSize: 12.5 }}>Calibration needed</span>

export default function Sensors() {
  const params = useParams()
  return (
    <SetupPage title="Sensor Calibration" width={1100}>
      <h3 className="n">Accelerometer{accelNeeded(params) && <Needed />}</h3>
      <AccelCalibration />
      <h3 className="n">Compass{compassNeeded(params, params.keys()) && <Needed />}</h3>
      <CompassCalibration />
    </SetupPage>
  )
}
