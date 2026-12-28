import { useId, type ReactNode } from 'react'
import { Checkbox, KeyValue, Radios, Select, SettingCheck, SettingNumber } from '../../components/index.ts'
import { useSetting } from '../../stores/index.ts'

const Section = ({ title, text, children }: { title: string; text: string; children: ReactNode }) => {
  const id = useId()
  return <section className="col g6" aria-labelledby={id}><h3 className="b" id={id} style={{ margin: 0 }}>{title}</h3><p className="s12 t2">{text}</p>{children}</section>
}

/** Terrain colors, radio line of sight and battery range on the maps. A change shows at once. TP Controls/PropagationSettings.cs */
export default function Propagation() {
  const [clearance, setClearance] = useSetting('Propagation_Elemap', false)
  const [height, setHeight] = useSetting('Propagation_Termap', false)
  const [cell, setCell] = useSetting('Propagation_Resolution', 4)
  const [step, setStep] = useSetting('Propagation_Rotational', 1)
  const [band, setBand] = useSetting('Propagation_Setalt', false)
  const mode = clearance ? 'clearance' : height ? 'height' : 'off'
  return (
    <div className="col g16">
      <Section title="Terrain Colors" text="Colors the ground around the vehicle.">
        <Radios label="Terrain colors" value={mode} onChange={(value) => {
          setClearance(value === 'clearance')
          setHeight(value === 'height')
        }} options={[{ value: 'off', label: 'Off' }, { value: 'clearance', label: 'Height above the ground (the vehicle’s clearance)' }, { value: 'height', label: 'Height of the ground (above sea level)' }]} />
        <KeyValue name="Cell size" tip="Smaller cells are finer and slower.">
          <Select label="Cell size" value={cell} onChange={setCell} width={120} options={[2, 4, 6, 8, 10].map((v) => ({ value: v, label: `${v} px` }))} />
        </KeyValue>
        <Checkbox checked={band} onChange={setBand}>Color only between these altitudes</Checkbox>
        <SettingNumber name="Lowest" setting="Propagation_Minalt" first={100} unit="m" min={-500} max={9000} step={10} decimals={0} disabled={!band} />
        <SettingNumber name="Highest" setting="Propagation_Maxalt" first={400} unit="m" min={-500} max={9000} step={10} decimals={0} disabled={!band} />
        <SettingCheck setting="Propagation_ShowScale">Show the color scale</SettingCheck>
      </Section>
      <Section title="RF Coverage" text="Where the vehicle can see the ground antenna at home, by line of sight, at the height it is at now.">
        <SettingCheck setting="Propagation_RFmap">Show the RF coverage</SettingCheck>
        <SettingNumber name="Antenna height" setting="Propagation_Height" first={2} unit="m" min={0} max={2000} step={0.1} decimals={1} />
        <SettingNumber name="Range" setting="Propagation_Range" first={2} unit="km" min={0.1} max={100} step={0.5} decimals={1} />
        <SettingNumber name="Clearance" setting="Propagation_Clearance" first={5} unit="m" min={0} max={2000} step={1} decimals={1} tip="Height the line of sight must clear the ground by. Also the top of the clearance colors." />
        <KeyValue name="Azimuth step" tip="Degrees between the directions looked in. Smaller steps are finer and slower.">
          <Select label="Azimuth step" value={step} onChange={setStep} width={120} options={[0.5, 1, 2, 5, 10].map((v) => ({ value: v, label: `${v}°` }))} />
        </KeyValue>
      </Section>
      <Section title="Range Left" text="Rings at the distance the battery has left.">
        <SettingCheck setting="Propagation_home_kmleft">Around home</SettingCheck>
        <SettingCheck setting="Propagation_drone_kmleft">Around the vehicle</SettingCheck>
        <SettingNumber name="Margin ring (0 to 1)" setting="Propagation_Tolerance" first={0.8} unit="" min={0} max={1} step={0.05} decimals={2} tip="A second ring, this share of the range in. 0 for none." />
      </Section>
    </div>
  )
}
