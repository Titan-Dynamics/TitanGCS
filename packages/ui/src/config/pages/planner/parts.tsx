/** Settings of the planner's page that are asked for elsewhere too: the units in the welcome, the GCS ID where a link is made. */
import { KeyValue, NumberField, SettingSelect } from '../../../components/index.ts'
import { useSetting } from '../../../stores/index.ts'

const lengths = [{ value: 'Meters', label: 'Meters' }, { value: 'Feet', label: 'Feet' }]
const speeds = [['meters_per_second', 'm/s'], ['fps', 'ft/s'], ['kph', 'km/h'], ['mph', 'mph'], ['knots', 'kts']].map(([value, label]) => ({ value: value!, label: label! }))

/** The default units: of distances, speeds and altitudes. `width`: of each list, in px, and `wide` of the speeds', whose names are longer. */
export function UnitSettings({ onCard, width, wide = width }: { onCard?: boolean; width?: number; wide?: number | undefined }) {
  return (
    <>
      <SettingSelect name="Distance" setting="distunits" first="Meters" options={lengths} onCard={onCard} width={width} />
      <SettingSelect name="Speed" setting="speedunits" first="meters_per_second" options={speeds} onCard={onCard} width={wide} />
      <SettingSelect name="Altitude" setting="altunits" first="Meters" options={lengths} onCard={onCard} width={width} />
    </>
  )
}
/** The system ID this station speaks as: the setting gcsid, 255 until it is changed. */
export function GcsId({ onCard, small, width = 130 }: { onCard?: boolean; small?: boolean; width?: number }) {
  const [gcs, setGcs] = useSetting('gcsid', 255)
  return <KeyValue name="GCS ID"><NumberField aria-label="GCS ID" onCard={onCard} small={small} width={width} min={1} max={4294967295} value={gcs} onChange={(v) => setGcs(Math.trunc(v))} /></KeyValue>
}
