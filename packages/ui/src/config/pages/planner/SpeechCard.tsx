import { useEffect, useState } from 'react'
import { speechDefaults, type SpeechConfig } from '@tgcs/core/api/speech.ts'
import { severityText } from '@tgcs/core/state/severity.ts'
import { Button, Card, Checkbox, Fold, IconButton, KeyValue, prompt, Select } from '../../../components/index.ts'
import { link, readSetting, readUnits, useSetting, writeSetting } from '../../../stores/index.ts'
import { hush, say, voiceKey, voices } from '../../../speech/speaker.ts'
import { toggleVario, useVario } from '../../../speech/vario.ts'

type Key = keyof SpeechConfig
interface Question { key: Key; title: string; label: string; kind?: 'number' | 'altitude' }
const say_ = 'What do you want it to say?'
/** TP's ticks with what each asks: ConfigPlanner.cs CHK_speech*_CheckedChanged. */
export const callouts: readonly { key: Key; name: string; ask: readonly Question[] }[] = [
  { key: 'speechwaypointenabled', name: 'Waypoint', ask: [{ key: 'speechwaypoint', title: 'Notification', label: say_ }] },
  { key: 'speechmodeenabled', name: 'Mode', ask: [{ key: 'speechmode', title: 'Notification', label: say_ }] },
  { key: 'speechbatteryenabled', name: 'Battery warning', ask: [
    { key: 'speechbattery', title: 'Notification', label: say_ }, { key: 'speechbatteryvolt', title: 'Battery level', label: 'What voltage do you want to warn at?', kind: 'number' },
    { key: 'speechbatterypercent', title: 'Battery level', label: 'What percentage do you want to warn at?', kind: 'number' }] },
  { key: 'speechaltenabled', name: 'Altitude warning', ask: [
    { key: 'speechalt', title: 'Notification', label: say_ }, { key: 'speechaltheight', title: 'Min alt', label: 'What altitude do you want to warn at? (relative to home)', kind: 'altitude' }] },
  { key: 'speecharmenabled', name: 'Arm and disarm', ask: [{ key: 'speecharm', title: 'Arm', label: say_ }, { key: 'speechdisarm', title: 'Disarmed', label: say_ }] },
  { key: 'speechlowspeedenabled', name: 'Low speed', ask: [
    { key: 'speechlowgroundspeed', title: 'Ground speed', label: say_ }, { key: 'speechlowgroundspeedtrigger', title: 'Speed trigger', label: 'What speed do you want to warn at (m/s)?', kind: 'number' },
    { key: 'speechlowairspeed', title: 'Air speed', label: say_ }, { key: 'speechlowairspeedtrigger', title: 'Speed trigger', label: 'What speed do you want to warn at (m/s)?', kind: 'number' }] },
  { key: 'speechcustomenabled', name: 'Time interval', ask: [{ key: 'speechcustom', title: 'Notification', label: say_ }] },
  { key: 'speechadsbenabled', name: 'Traffic', ask: [] },
]
const number = (text: string) => (text.trim() !== '' && Number.isFinite(Number(text)) ? undefined : 'Enter a number.')

/** Asks them one after the other. Canceled, nothing is changed. */
export async function askTexts(questions: readonly Question[]): Promise<boolean> {
  const answers: [Key, string | number][] = []
  const alt = readUnits().alt
  for (const { key, title, label, kind } of questions) {
    const now = readSetting(key, speechDefaults[key])
    const factor = kind === 'altitude' ? alt.multiplier : 1
    const text = await prompt({
      title, label: kind === 'altitude' && alt.name !== 'm' ? `${label} in ${alt.name}` : label, action: 'OK',
      value: kind ? String(Number((Number(now) * factor).toFixed(2))) : String(now), ...(kind && { check: number }),
    })
    if (text === null) return false
    answers.push([key, kind ? Number((Number(text) / factor).toFixed(3)) : text])
  }
  for (const [key, value] of answers) writeSetting(key, value)
  return true
}

function Callout({ of: { key, name, ask } }: { of: (typeof callouts)[number] }) {
  const [on, set] = useSetting(key, false)
  return (
    <div className="fx g4" style={{ minHeight: 24 }}>
      <Checkbox checked={on} onChange={(v) => void (v ? askTexts(ask) : Promise.resolve(true)).then((yes) => yes && set(v))}>{name}</Checkbox>
      {on && ask.length > 0 && <IconButton icon="gear" iconSize={13} label={`Change what ${name} says`} onClick={() => void askTexts(ask)} />}
    </div>
  )
}
/** MAV_SEVERITY 0 to 7 in words */
const severities = [0, 1, 2, 3, 4, 5, 6, 7].map((s) => severityText(s, 'words') ?? String(s))

export function SpeechCard() {
  const [on, setOn] = useSetting('speechenable', false)
  const [armedOnly, setArmedOnly] = useSetting('speech_armed_only', false)
  const [severity, setSeverity] = useSetting('severity', 4)
  const [noRc, setNoRc] = useSetting('norcreceiver', false)
  const [summary, setSummary] = useSetting('SHOWAGAIN_FlightSummary', true)
  const [voice, setVoice] = useSetting(voiceKey, '')
  const vario = useVario((s) => s.running)
  const [list, setList] = useState(voices)
  useEffect(() => {
    if (typeof speechSynthesis === 'undefined') return
    const changed = () => setList(voices())
    changed()
    speechSynthesis.addEventListener('voiceschanged', changed)
    return () => speechSynthesis.removeEventListener('voiceschanged', changed)
  }, [])
  const test = async () => {
    hush()
    say(await link.call('speech.preview', { text: readSetting('speechcustom', speechDefaults.speechcustom) }).catch(() => 'Speech is on'))
  }
  return (
    <Card title="Messages and speech">
      <div className="col">
        <Checkbox checked={on} onChange={(v) => {
          setOn(v)
          if (!v) hush()
        }}>Enable speech</Checkbox>
        <Fold open={on}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2px 8px', padding: '8px 0 0 24px' }}>
            {callouts.map((c) => <Callout key={c.key} of={c} />)}
            <Checkbox checked={armedOnly} onChange={setArmedOnly}>Only when armed</Checkbox>
          </div>
        </Fold>
      </div>
      <KeyValue name="Voice"><Select label="Voice" onCard width={190} disabled={!list.length} value={list.some((v) => v.voiceURI === voice) ? voice : ''} onChange={setVoice}
        options={[{ value: '', label: list.length ? "The system's voice" : 'No voices on this computer' }, ...list.map((v) => ({ value: v.voiceURI, label: v.name, hint: v.lang }))]} />
        <Button disabled={!list.length} onClick={() => void test()}>Test</Button></KeyValue>
      <KeyValue name="Severity shown and spoken"><Select label="Severity" onCard width={190} value={severity} onChange={setSeverity}
        options={severities.map((s, value) => ({ value, label: value === 0 ? s : value === 7 ? 'Everything' : `${s} and above` }))} /></KeyValue>
      <Checkbox checked={noRc} onChange={setNoRc}>No RC receiver</Checkbox>
      <Checkbox checked={summary} onChange={setSummary}>Show a flight summary on disarm</Checkbox>
      <KeyValue name="Vario: the climb rate as a tone"><Button onClick={toggleVario}>{vario ? 'Stop vario' : 'Start vario'}</Button></KeyValue>
    </Card>
  )
}
