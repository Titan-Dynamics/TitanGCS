/** The four round gauges. TP GCSViews/FlightData.cs tabPage1_Resize and the AGauges of FlightData.Designer.cs. */
import { plotValue } from '@tgcs/core/plots/multi-plot.ts'
import type { DisplayUnits } from '@tgcs/core/util/units.ts'

export interface Scale { min: number; max: number; /** between numbers */ major: number; /** degrees clockwise from the top */ from: number; sweep: number }
/** Where a value is on the dial, in degrees from the top; at the end for what is past it. */
export const angleOf = (s: Scale, value: number): number =>
  s.from + (Math.max(0, Math.min(1, ((Number.isFinite(value) ? value : s.min) - s.min) / (s.max - s.min))) * s.sweep)

const steps = [1, 2, 2.5, 5, 10]
/** A round step that marks some 6 to 12 places. */
export function majorStep(span: number): number {
  const rough = span / 10, ten = 10 ** Math.floor(Math.log10(rough))
  return steps.find((s) => s * ten >= rough * 0.999)! * ten
}
/** TP's scale ends at 60 unless GspeedMAX says otherwise; from the lower left round to the lower right. */
export const speedScale = (max: number): Scale => ({ min: 0, max, major: majorStep(max), from: 225, sweep: 270 })
/** TP's goes to 10 whatever the unit; here to 10 m/s in the unit shown. */
export function climbScale(multiplier: number): Scale {
  const ten = 10 * multiplier, round = majorStep(ten * 10) // a round number at or over it
  return { min: -round, max: round, major: round / 5, from: 110, sweep: 320 }
}
/** as an altimeter: the long hand goes round once in 1000, the short one in 10 000 */
export const altitudeScale: Scale = { min: 0, max: 10, major: 1, from: 0, sweep: 360 }
export const headingScale: Scale = { min: 0, max: 360, major: 30, from: 0, sweep: 360 }
export const turn = (value: number, whole: number): number => ((value % whole) + whole) % whole

/** Two by two where the pane is about square, else all in a row; without the climb where that is too narrow. */
export function arrange(width: number, height: number): { columns: number; climb: boolean } {
  const ratio = width / height
  if (ratio > 0.5 && ratio < 1.9) return { columns: 2, climb: true }
  return width < 500 ? { columns: 3, climb: false } : { columns: 4, climb: true }
}

/** A gauge of the tab: one of TP's four, or a status value between two ends, which is ours. */
export interface ValueGauge { kind: 'value'; field: string; min: number; max: number }
const KINDS = ['speed', 'altitude', 'climb', 'heading'] as const
export type Gauge = { kind: (typeof KINDS)[number] } | ValueGauge
/** TP's four, in its order (FlightData.Designer.cs): what the tab has until it is changed. */
export const defaultGauges: readonly Gauge[] = KINDS.map((kind) => ({ kind }))
export const isDefault = (list: readonly Gauge[]): boolean => list.length === KINDS.length && list.every((g, i) => g.kind === KINDS[i])
/** The gauges as they are kept, in the setting Gauges_List, which is ours; TP's four where nothing is kept, or nothing that reads. */
export function readGauges(saved: string): Gauge[] {
  let list: unknown
  try {
    list = JSON.parse(saved)
  } catch {
    return [...defaultGauges]
  }
  if (!Array.isArray(list)) return [...defaultGauges]
  return list.flatMap((g: unknown): Gauge[] => {
    if (typeof g !== 'object' || g === null) return []
    const { kind, field, min, max } = g as Record<string, unknown>
    const own = KINDS.find((k) => k === kind)
    if (own) return [{ kind: own }]
    return kind === 'value' && typeof field === 'string' && typeof min === 'number' && typeof max === 'number' && Number.isFinite(min) && Number.isFinite(max) && max > min ? [{ kind, field, min, max }] : []
  })
}
/** Between two ends, from the lower left round to the lower right, as the speed's. */
export const valueScale = (min: number, max: number): Scale => ({ min, max, major: majorStep(max - min), from: 225, sweep: 270 })
/** How many beside each other leave the dials largest: each is as wide as it is high, with its name under it. */
export function columnsFor(count: number, width: number, height: number, caption = 34): number {
  let best = 1, size = -Infinity
  for (let cols = 1; cols <= count; cols++) {
    const s = Math.min(width / cols, height / Math.ceil(count / cols) - caption)
    if (s > size) {
      size = s
      best = cols
    }
  }
  return best
}

/** A hand of a dial, or the mark it points to. */
export interface Hand { value: number; color: string; length: number; width: number; /** what it points to, not at */ bug?: boolean }
/** What a dial shows of the values: the number under its hub, and where its hands point. */
export interface Reading { scale: Scale; text: string; hands: readonly Hand[] }
export type Values = Readonly<Record<string, unknown>>

/** A number as a dial writes it, without -0; a dash where there is no vehicle or no number. */
export const say = (v: Values | undefined, x: number, places = 0): string => (v && Number.isFinite(x) ? (Object.is(Number(x.toFixed(places)), -0) ? 0 : x).toFixed(places) : '–')
const num = (v: Values | undefined, name: string): number => (typeof v?.[name] === 'number' ? v[name] : 0)
/** What one gauge shows of the values. `max`: the speed's scale ends there. */
export function readingOf(g: Gauge, v: Values | undefined, units: DisplayUnits, max: number): Reading {
  const speed = units.speed.multiplier
  const air = num(v, 'airspeed') * speed, ground = num(v, 'groundspeed') * speed, rise = num(v, 'verticalspeed') * speed
  const alt = num(v, 'alt') * units.alt.multiplier, target = num(v, 'targetalt') * units.alt.multiplier
  switch (g.kind) {
    case 'speed': return {
      scale: speedScale(max > 0 ? max : 60), text: say(v, air),
      hands: [{ value: ground, color: 'var(--t2)', length: 62, width: 3 }, { value: air, color: 'var(--mg)', length: 76, width: 5 }],
    }
    case 'altitude': return {
      scale: altitudeScale, text: say(v, alt),
      hands: [{ value: turn(target / 100, 10), color: 'var(--vi)', length: 0, width: 0, bug: true }, { value: turn(alt / 1000, 10), color: 'var(--t2)', length: 42, width: 6 }, { value: turn(alt / 100, 10), color: 'var(--cy)', length: 76, width: 4 }],
    }
    case 'climb': return { scale: climbScale(speed), text: say(v, rise, 1), hands: [{ value: rise, color: 'var(--yl)', length: 76, width: 5 }] }
    case 'heading': return {
      scale: headingScale, text: `${say(v, turn(num(v, 'yaw'), 360))}°`,
      hands: [{ value: turn(num(v, 'nav_bearing'), 360), color: 'var(--mg)', length: 0, width: 0, bug: true }, { value: turn(num(v, 'yaw'), 360), color: 'var(--vi)', length: 76, width: 5 }],
    }
    case 'value': {
      // in the display's units, as the Status tab has it; as many decimals as its scale is fine
      const value = plotValue(g.field, v?.[g.field], units), span = g.max - g.min
      return { scale: valueScale(g.min, g.max), text: say(v, value, span >= 100 ? 0 : span >= 10 ? 1 : 2), hands: [{ value, color: 'var(--cy)', length: 76, width: 5 }] }
    }
  }
}
/** Where a hand is turned to, as the dial draws it: to a hundredth of a degree. */
export const handAngle = (scale: Scale, value: number): string => angleOf(scale, value).toFixed(2)
/** What the dials draw of their readings: each one's number and the turn of its hands. The same for two readings that look the same. */
export const drawnKey = (readings: readonly Reading[]): string => readings.map((r) => `${r.text}@${r.hands.map((h) => handAngle(r.scale, h.value)).join(',')}`).join('|')
