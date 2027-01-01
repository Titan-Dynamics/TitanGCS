/** What filters make of each frequency, as two graphs that move together: how much gets through, and how late. */
import { useMemo, useState } from 'react'
import { decibels, unwrapPhase, type Response } from '@tgcs/core/logs/filters.ts'
import { significant } from '@tgcs/core/util/number.ts'
import { Checkbox, Select } from '../../components/index.ts'
import { logTicks, PlotLegend, TimePlot, type Range } from '../../plots/index.ts'

/** How frequencies and their strength are shown. */
export interface Look { db: boolean; wrapped: boolean; log: boolean; rpm: boolean }
export const usualLook: Look = { db: true, wrapped: false, log: true, rpm: false }

/** The axis of frequencies, for any plot: its values, what they read and where its lines are. */
export function frequencyAxis({ log, rpm }: Pick<Look, 'log' | 'rpm'>): { x: (hz: number) => number; text: (x: number, exact: boolean) => string; label: string; ticks?: (from: number, to: number) => number[] } {
  const by = rpm ? 60 : 1, unit = rpm ? 'RPM' : 'Hz'
  const text = (value: number, exact: boolean) => (exact ? `${significant(value, 5)} ${unit}` : value >= 1000 ? `${significant(value / 1000, 3)}k` : `${significant(value, 3)}`)
  const own = { label: rpm ? 'Frequency (RPM)' : 'Frequency (Hz)' }
  return log ? { ...own, x: (hz) => Math.log10(hz * by), text: (x, exact) => text(10 ** x, exact), ticks: logTicks } : { ...own, x: (hz) => hz * by, text }
}
export function LookFields({ look, phase, onChange, children }: { look: Look; phase?: boolean; onChange: (look: Look) => void; children?: React.ReactNode }) {
  return (
    <div className="fx g10 wrap">
      <label className="fx g6 s12">Magnitude<Select small label="Magnitude" width={92} value={look.db ? 1 : 0} onChange={(v) => onChange({ ...look, db: v === 1 })} options={[{ value: 1, label: 'dB' }, { value: 0, label: 'Linear' }]} /></label>
      {phase && <label className="fx g6 s12">Phase<Select small label="Phase" width={112} value={look.wrapped ? 1 : 0} onChange={(v) => onChange({ ...look, wrapped: v === 1 })} options={[{ value: 0, label: 'Unwrapped' }, { value: 1, label: '±180°' }]} /></label>}
      <UnitFields look={look} onChange={(v) => onChange({ ...look, ...v })} />
      {children}
    </div>
  )
}

/** What the axis of frequencies is in. */
export function UnitFields({ look, onChange }: { look: Pick<Look, 'log' | 'rpm'>; onChange: (look: Pick<Look, 'log' | 'rpm'>) => void }) {
  return (
    <label className="fx g6 s12">Frequency<Select small label="Frequency" width={92} value={look.log ? 1 : 0} onChange={(v) => onChange({ ...look, log: v === 1 })} options={[{ value: 1, label: 'Log' }, { value: 0, label: 'Linear' }]} />
      <Select small label="Unit" width={76} value={look.rpm ? 1 : 0} onChange={(v) => onChange({ ...look, rpm: v === 1 })} options={[{ value: 0, label: 'Hz' }, { value: 1, label: 'RPM' }]} /></label>
  )
}

export interface ResponseLine { label: string; color: string; width?: number; dash?: number[]; response: Response }
const SILENT = -120
export function ResponseGraphs({ name, freq, lines, look }: { name: string; freq: readonly number[]; lines: readonly ResponseLine[]; look: Look }) {
  const [view, setView] = useState<Range>()
  const axis = useMemo(() => frequencyAxis(look), [look])
  const { gain, phase } = useMemo(() => {
    const x = freq.map(axis.x)
    return {
      // nothing gets through the very middle of a notch: the graph would be all about that
      gain: [x, ...lines.map((l) => (look.db ? l.response.gain.map((g) => Math.max(SILENT, decibels(g))) : l.response.gain))],
      phase: [x, ...lines.map((l) => (look.wrapped ? l.response.phase : unwrapPhase(l.response.phase)))],
    }
  }, [freq, lines, look, axis])
  const series = lines.map((l) => ({ label: l.label, color: l.color, width: l.width ?? 2, dash: l.dash }))
  const both = { series, view, onView: setView, sync: name, yRoom: 62, xText: axis.text, xLabel: axis.label, ...(axis.ticks && { xTicks: axis.ticks }) }
  return (
    <div className="col g8 grow lt-pair">
      <section className="col g4 la-graph"><span className="b s12">Magnitude</span><TimePlot {...both} label={`${name}: magnitude`} data={gain} yText={(y) => `${significant(y, 3)}${look.db ? ' dB' : ''}`} /></section>
      <section className="col g4 la-graph"><span className="b s12">Phase</span><TimePlot {...both} label={`${name}: phase`} data={phase} {...(look.wrapped && { left: [-180, 180] as const })} yText={(y) => `${significant(y, 3)}°`} /></section>
      {lines.length > 1 && <PlotLegend items={lines.map(({ label, color }) => ({ label, color }))} />}
    </div>
  )
}
/** A tick in the row of LookFields. */
export const PartsTick = ({ on, onChange, children }: { on: boolean; onChange: (on: boolean) => void; children: string }) => <Checkbox checked={on} onChange={onChange}>{children}</Checkbox>
