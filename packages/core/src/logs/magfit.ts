/**
 * Compass calibration from a flight, as ArduPilot's MAGFit does it (github.com/ArduPilot/WebTools, MAGFit/magfit.js, GPL v3): the field measured
 * is fitted to the one the World Magnetic Model has for the place, turned into the vehicle by its attitude.
 */
import type { MagCalibration, MagFitResult, MagFitted, MagSetup, Three } from '../api/services-logs.ts'
import { solve, type Vec } from '../setup/mag-fit.ts'
import { DEG, wrap180 } from '../util/math.ts'
import { magneticField } from './expression.ts'
import type { DataLog } from './format.ts'
import { valueAt, type Track } from './notch-tracking.ts'
import { paramValues } from './query.ts'
import { windowRange } from './windows.ts'

type Quaternion = readonly [w: number, x: number, y: number, z: number]
const fromEuler = (roll: number, pitch: number, yaw: number): Quaternion => {
  const [cr, cp, cy, sr, sp, sy] = [Math.cos(roll / 2), Math.cos(pitch / 2), Math.cos(yaw / 2), Math.sin(roll / 2), Math.sin(pitch / 2), Math.sin(yaw / 2)]
  return [cr * cp * cy + sr * sp * sy, sr * cp * cy - cr * sp * sy, cr * sp * cy + sr * cp * sy, cr * cp * sy - sr * sp * cy]
}
const back = ([w, x, y, z]: Quaternion): Quaternion => [w, -x, -y, -z]
const turn = ([w, x, y, z]: Quaternion, v: Vec): Vec => {
  const a = 2 * (y * v[2] - z * v[1]), b = 2 * (z * v[0] - x * v[2]), c = 2 * (x * v[1] - y * v[0])
  return [v[0] + w * a + y * c - z * b, v[1] + w * b + z * a - x * c, v[2] + w * c + x * b - y * a]
}
const between = (a: Quaternion, b: Quaternion, t: number): Quaternion => {
  const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], sign = dot < 0 ? -1 : 1
  if (Math.abs(dot) >= 1) return a
  const angle = Math.acos(Math.abs(dot)), p = Math.sin((1 - t) * angle) / Math.sin(angle), q = (sign * Math.sin(t * angle)) / Math.sin(angle)
  return [a[0] * p + b[0] * q, a[1] * p + b[1] * q, a[2] * p + b[2] * q, a[3] * p + b[3] * q]
}

/** Roll, pitch and yaw in degrees of each way a compass can be mounted, by the number ArduPilot has for it (its Rotation enum). */
const MOUNTS: Record<number, Vec> = {
  ...Object.fromEntries([0, 180].flatMap((roll, k) => [0, 45, 90, 135, 180, 225, 270, 315].map((yaw, i) => [k * 8 + i, [roll, 0, yaw]]))), 12: [0, 180, 0],
  16: [90, 0, 0], 17: [90, 0, 45], 18: [90, 0, 90], 19: [90, 0, 135], 20: [270, 0, 0], 21: [270, 0, 45], 22: [270, 0, 90], 23: [270, 0, 135], 24: [0, 90, 0], 25: [0, 270, 0], 26: [0, 180, 90], 27: [0, 180, 270],
  28: [90, 90, 0], 29: [180, 90, 0], 30: [270, 90, 0], 31: [90, 180, 0], 32: [270, 180, 0], 33: [90, 270, 0], 34: [180, 270, 0], 35: [270, 270, 0], 36: [90, 180, 90], 37: [90, 0, 270], 38: [90, 68.8, 293.3],
  39: [0, 315, 0], 40: [90, 315, 0], 41: [0, 7, 0], 42: [45, 0, 0], 43: [315, 0, 0],
}
export const mount = (n: number): Quaternion | undefined => { const r = MOUNTS[n]; return r && fromEuler(r[0] * DEG, r[1] * DEG, r[2] * DEG) }
/** Those a wrong one is looked for among: 26 and 27 are 14 and 10 again, and nothing is mounted as 38 or 41. */
const LIKELY = Object.keys(MOUNTS).map(Number).filter((n) => ![26, 27, 38, 41].includes(n))
const isSquare = (n: number) => MOUNTS[n]!.every((a) => a % 90 === 0)

/** The names of a compass's parameters, from 1. */
export function compassNames(n: number) {
  const k = n === 1 ? '' : String(n), three = (name: string) => ['X', 'Y', 'Z'].map((a) => `COMPASS_${name}${k}_${a}`)
  return { use: `COMPASS_USE${k}`, external: n === 1 ? 'COMPASS_EXTERNAL' : `COMPASS_EXTERN${n}`, id: `COMPASS_DEV_ID${k}`, offsets: three('OFS'), diagonals: three('DIA'), offDiagonals: three('ODI'), motor: three('MOT'), scale: `COMPASS_SCALE${k}`, orientation: `COMPASS_ORIENT${k}` }
}
/** A calibration as the parameters that hold it. */
export function calibrationParams(n: number, c: MagCalibration): [name: string, value: number][] {
  const names = compassNames(n), three = (k: 'offsets' | 'diagonals' | 'offDiagonals' | 'motor') => names[k].map((name, i): [string, number] => [name, c[k][i]!])
  return [...three('offsets'), ...three('diagonals'), ...three('offDiagonals'), ...three('motor'), [names.scale, c.scale], [names.orientation, c.orientation]]
}

const SOURCES = [{ id: 'EKF3', label: 'EKF3', type: 'XKQ', ekf: 3 }, { id: 'EKF2', label: 'EKF2', type: 'NKQ', ekf: 2 }, { id: 'DCM', label: 'DCM', type: 'AHR2', ekf: 0 }] as const
/** The type of the messages with its quaternion, where the log has them. */
function quaternions(log: DataLog, id: string): string | undefined {
  const s = SOURCES.find((s) => s.id === id)
  if (!s || !log.formats.get(s.type)?.fields.includes('Q1') || !log.counts.get(s.type)) return undefined
  if (!log.hasInstances(s.type)) return s.type
  const core = id === 'EKF3' ? paramValues(log).get('EK3_PRIMARY') ?? 0 : 0
  return (log.instances.get(s.type) ?? []).map(Number).includes(core) ? `${s.type}[${core}]` : undefined
}
const typesOf = (log: DataLog, n: number): string => (log.hasInstances('MAG') ? `MAG[${n - 1}]` : n === 1 ? 'MAG' : `MAG${n}`)
function calibrationOf(params: ReadonlyMap<string, number>, n: number): MagCalibration {
  const names = compassNames(n), three = (of: readonly string[], or: number): Three => [params.get(of[0]!) ?? or, params.get(of[1]!) ?? or, params.get(of[2]!) ?? or]
  return { offsets: three(names.offsets, 0), diagonals: three(names.diagonals, 0), offDiagonals: three(names.offDiagonals, 0), motor: three(names.motor, 0), scale: params.get(names.scale) ?? 0, orientation: params.get(names.orientation) ?? 0 }
}
/** Where it flew: the last origin of the EKF, the last position, or the origin that is set. */
function placeOf(log: DataLog, params: ReadonlyMap<string, number>): [lat: number, lng: number] | undefined {
  for (const type of ['ORGN', 'POS', 'GPS']) {
    if (!log.formats.get(type)?.fields.includes('Lat')) continue
    let last: [number, number] | undefined
    for (const r of log.of(type)) if (r.number('Lat') !== 0 || r.number('Lng') !== 0) last = [r.number('Lat'), r.number('Lng')]
    if (last) return last
  }
  const lat = params.get('AHRS_ORIGIN_LAT') ?? 0, lng = params.get('AHRS_ORIGIN_LON') ?? 0
  return lat || lng ? [lat, lng] : undefined
}
/** The compasses of a log, and what they can be fitted with. */
export function magSetup(log: DataLog): MagSetup {
  const params = paramValues(log), range: [number, number] = [Infinity, -Infinity]
  const compasses = [1, 2, 3].flatMap((n) => {
    const type = typesOf(log, n), names = compassNames(n)
    let count = 0, healthy = true
    if (log.formats.has(type.replace(/\[.*/, ''))) for (const r of log.of(type)) {
      count++
      if (r.has('Health') && r.number('Health') !== 1) healthy = false
      range[0] = Math.min(range[0], r.timeMs)
      range[1] = Math.max(range[1], r.timeMs)
    }
    return count > 1 ? [{ compass: n, id: params.get(names.id) ?? 0, use: (params.get(names.use) ?? 1) !== 0, external: (params.get(names.external) ?? 0) > 0, healthy, existing: calibrationOf(params, n) }] : []
  })
  const attitudes = SOURCES.filter((s) => quaternions(log, s.id)), ekf = params.get('AHRS_EKF_TYPE'), place = placeOf(log, params)
  return { compasses, attitudes: attitudes.map(({ id, label }) => ({ id, label })), attitude: (attitudes.find((s) => s.ekf === ekf) ?? attitudes[0])?.id, range, current: currentOf(log) !== undefined, ...(place && { place }) }
}
/** The battery's current, where it is measured. */
function currentOf(log: DataLog): Track | undefined {
  const type = log.formats.has('BAT') ? (log.hasInstances('BAT') ? 'BAT[0]' : 'BAT') : undefined
  if (!type || !log.formats.get('BAT')!.fields.includes('Curr')) return undefined
  const times: number[] = [], values: number[] = []
  for (const r of log.of(type)) {
    const v = r.number('Curr')
    if (!Number.isFinite(v)) continue
    times.push(r.timeMs)
    values.push(v)
  }
  return values.some((v) => v !== 0) ? { times: Float64Array.from(times), values: Float64Array.from(values) } : undefined
}

const scales = (k: number) => k <= 1.5 && k >= 1 / 1.5
const ironOf = (c: MagCalibration): [Vec, Vec, Vec] | undefined => (c.diagonals.every((d) => d === 0) ? undefined
  : [[c.diagonals[0], c.offDiagonals[0], c.offDiagonals[1]], [c.offDiagonals[0], c.diagonals[1], c.offDiagonals[2]], [c.offDiagonals[1], c.offDiagonals[2], c.diagonals[2]]])
const by = (m: readonly Vec[], v: Vec): Vec => [m[0]![0] * v[0] + m[0]![1] * v[1] + m[0]![2] * v[2], m[1]![0] * v[0] + m[1]![1] * v[1] + m[1]![2] * v[2], m[2]![0] * v[0] + m[2]![1] * v[1] + m[2]![2] * v[2]]
/** What a reading is with a calibration, as the vehicle works it out. */
export function corrected(c: MagCalibration, raw: Vec, amps = 0): Vec {
  const k = scales(c.scale) ? c.scale : 1, iron = ironOf(c), v: Vec = [(raw[0] + c.offsets[0]) * k, (raw[1] + c.offsets[1]) * k, (raw[2] + c.offsets[2]) * k], w = iron ? by(iron, v) : v
  return [w[0] + amps * c.motor[0], w[1] + amps * c.motor[1], w[2] + amps * c.motor[2]]
}
const inverse = (m: readonly Vec[]): Vec[] | undefined => {
  const columns = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((e) => solve(m.map((r) => [...r]), e))
  return columns.every((c) => c !== undefined) ? [0, 1, 2].map((r): Vec => [columns[0]![r]!, columns[1]![r]!, columns[2]![r]!]) : undefined
}

/** The readings of a compass: as the vehicle used them, and as its sensor had them. */
interface Readings { times: Float64Array; used: Vec[]; raw: Vec[]; turned: boolean }
function readings(log: DataLog, n: number, c: MagCalibration, external: boolean, from: number, to: number): Readings {
  const times: number[] = [], used: Vec[] = [], raw: Vec[] = [], iron = ironOf(c), unbend = iron && inverse(iron), k = scales(c.scale) ? 1 / c.scale : 1
  const mounted = external ? mount(c.orientation) : undefined, unturn = mounted && back(mounted), or = (x: number) => (Number.isFinite(x) ? x : 0)
  for (const r of log.of(typesOf(log, n))) {
    if (r.timeMs < from || r.timeMs > to) continue
    const v: Vec = [r.number('MagX'), r.number('MagY'), r.number('MagZ')]
    if (!v.every(Number.isFinite)) continue
    let w: Vec = [v[0] - or(r.number('MOX')), v[1] - or(r.number('MOY')), v[2] - or(r.number('MOZ'))]
    if (unbend) w = by(unbend, w)
    w = [w[0] * k - or(r.number('OfsX')), w[1] * k - or(r.number('OfsY')), w[2] * k - or(r.number('OfsZ'))]
    times.push(r.timeMs)
    used.push(v)
    raw.push(unturn ? turn(unturn, w) : w)
  }
  return { times: Float64Array.from(times), used, raw, turned: unturn !== undefined }
}
function attitudesAt(log: DataLog, type: string, at: Float64Array): Quaternion[] {
  const times: number[] = [], q: Quaternion[] = []
  for (const r of log.of(type)) {
    times.push(r.timeMs)
    q.push([r.number('Q1'), r.number('Q2'), r.number('Q3'), r.number('Q4')])
  }
  let i = 0
  return Array.from(at, (t) => {
    if (t <= times[0]!) return q[0]!
    if (t >= times.at(-1)!) return q.at(-1)!
    while (times[i + 1]! <= t) i++
    return between(q[i]!, q[i + 1]!, (t - times[i]!) / (times[i + 1]! - times[i]!))
  })
}

/** Directions around the vehicle, evenly apart. Readings count by how many others came from the same one, or a hover would outweigh all turns. */
const DIRECTIONS = Array.from({ length: 80 }, (_, i): Vec => {
  const k = i + 0.5, down = Math.acos(1 - (2 * k) / 80), around = Math.PI * (1 + Math.sqrt(5)) * k
  return [Math.cos(around) * Math.sin(down), Math.sin(around) * Math.sin(down), Math.cos(down)]
})
function weightsOf(field: readonly Vec[]): { weights: number[]; coverage: number } {
  const count = new Array<number>(DIRECTIONS.length).fill(0), nearest = field.map((v) => {
    let best = 0, most = -Infinity
    for (const [i, d] of DIRECTIONS.entries()) {
      const near = v[0] * d[0] + v[1] * d[1] + v[2] * d[2]
      if (near > most) [best, most] = [i, near]
    }
    count[best]!++
    return best
  })
  const seen = count.filter((c) => c > 0).length
  return { weights: nearest.map((i) => field.length / seen / count[i]!), coverage: seen / DIRECTIONS.length }
}

/** Least squares over all readings of `rows`: what each of the unknowns does to x, y and z. */
function fitted(count: number, unknowns: number, weights: readonly number[], rows: (i: number, out: Float64Array) => void, wanted: (i: number) => Vec): number[] | undefined {
  const a = Array.from({ length: unknowns }, () => new Array<number>(unknowns).fill(0)), b = new Array<number>(unknowns).fill(0), row = new Float64Array(unknowns * 3)
  for (let n = 0; n < count; n++) {
    const v = wanted(n), w = weights[n]!
    rows(n, row.fill(0))
    for (let axis = 0; axis < 3; axis++) for (let i = 0, at = axis * unknowns; i < unknowns; i++) {
      const x = row[at + i]! * w
      if (x === 0) continue
      b[i]! += x * v[axis]!
      for (let j = 0; j < unknowns; j++) a[i]![j]! += x * row[at + j]!
    }
  }
  // all alike in size, or the smallest would be lost in the largest
  const size = a.map((r, i) => Math.sqrt(r[i]!))
  if (size.some((s) => !(s > 0))) return undefined
  return solve(a.map((r, i) => r.map((x, j) => x / size[i]! / size[j]!)), b.map((x, i) => x / size[i]!))?.map((x, i) => x / size[i]!)
}
export type FitKind = Exclude<MagFitted['kind'], 'existing'>
const KINDS: readonly FitKind[] = ['offsets', 'scale', 'iron']
/** What a calibration may be for it to be believed; none outside of it is offered. */
const LIMITS = { offsets: [-1500, 1500], diagonals: [0.8, 1.2], offDiagonals: [-0.2, 0.2], scale: [0.8, 1.2] } as const
const within = (v: number, [least, most]: readonly [number, number]) => v > least && v < most
const believable = (c: MagCalibration) => c.offsets.every((v) => within(v, LIMITS.offsets)) && c.diagonals.every((v) => within(v, LIMITS.diagonals)) && c.offDiagonals.every((v) => within(v, LIMITS.offDiagonals)) && within(c.scale, LIMITS.scale)

function calibrate(kind: FitKind, r: readonly Vec[], field: readonly Vec[], weights: readonly number[], amps: ArrayLike<number> | undefined, orientation: number): MagCalibration | undefined {
  const own = kind === 'offsets' ? 3 : kind === 'scale' ? 4 : 9, unknowns = own + (amps ? 3 : 0)
  const x = fitted(r.length, unknowns, weights, (n, out) => {
    const [a, b, c] = r[n]!, set = (axis: number, i: number, v: number) => { out[axis * unknowns + i] = v }
    for (let k = 0; k < 3; k++) {
      set(k, k, 1)
      if (amps) set(k, own + k, amps[n]!)
      if (kind === 'scale') set(k, 3, r[n]![k]!)
      if (kind === 'iron') set(k, 3 + k, r[n]![k]!)
    }
    if (kind !== 'iron') return
    set(0, 6, b); set(1, 6, a)
    set(0, 7, c); set(2, 7, a)
    set(1, 8, c); set(2, 8, b)
  }, (n) => (kind === 'offsets' ? [field[n]![0] - r[n]![0], field[n]![1] - r[n]![1], field[n]![2] - r[n]![2]] : field[n]!))
  if (!x) return undefined
  const first: Three = [x[0]!, x[1]!, x[2]!], rest = { motor: (amps ? x.slice(own) : [0, 0, 0]) as Three, orientation }, plain = { diagonals: [1, 1, 1] as Three, offDiagonals: [0, 0, 0] as Three }
  if (kind === 'offsets') return { ...rest, ...plain, offsets: first, scale: 1 }
  // the vehicle adds the offsets first
  if (kind === 'scale') return { ...rest, ...plain, offsets: first.map((v) => v / x[3]!) as Three, scale: x[3]! }
  const iron = { diagonals: x.slice(3, 6) as Three, offDiagonals: x.slice(6, 9) as Three }, undo = inverse(ironOf({ ...rest, ...iron, offsets: first, scale: 1 })!)
  if (!undo) return undefined
  const scale = (iron.diagonals[0] + iron.diagonals[1] + iron.diagonals[2]) / 3, share = (v: Three) => v.map((d) => d / scale) as Three
  return { ...rest, offsets: [...by(undo, first)] as Three, scale, diagonals: share(iron.diagonals), offDiagonals: share(iron.offDiagonals) }
}

/** The mount that fits best, and how many times worse the next one is. */
function bestMount(raw: readonly Vec[], field: readonly Vec[], weights: readonly number[], all: boolean): { best: number; ratio: number } {
  const mean = (v: readonly Vec[]): Vec => v.reduce((s, x): Vec => [s[0] + x[0] / v.length, s[1] + x[1] / v.length, s[2] + x[2] / v.length], [0, 0, 0]), middle = mean(field)
  const found = LIKELY.filter((n) => all || isSquare(n)).map((n) => {
    const q = mount(n)!, v = raw.map((x) => turn(q, x)), m = mean(v)
    return { n, error: v.reduce((s, x, i) => s + ((x[0] - m[0] - field[i]![0] + middle[0]) ** 2 + (x[1] - m[1] - field[i]![1] + middle[1]) ** 2 + (x[2] - m[2] - field[i]![2] + middle[2]) ** 2) * weights[i]!, 0) }
  }).sort((a, b) => a.error - b.error)
  return { best: found[0]!.n, ratio: found[1]!.error / found[0]!.error }
}

const MOST_POINTS = 2000
export interface MagFitQuery { attitude: string; lat: number; lng: number; from?: number | undefined; to?: number | undefined; /** by compass, which mounts a wrong one may be put right to */ mounts: Record<string, 'square' | 'all'> }
/** Every compass fitted over `from` to `to` in ms, in each of the ways there are. */
export function* magFit(log: DataLog, q: MagFitQuery): Generator<number, MagFitResult> {
  const at = magneticField(q.lat, q.lng), type = quaternions(log, q.attitude)
  if (!at) throw new Error('There is no magnetic field for this place')
  if (!type) throw new Error('The log has no such attitude')
  const north = turn(fromEuler(0, -at.inclination * DEG, at.declination * DEG), [at.intensity * 1000, 0, 0]), setup = magSetup(log), current = currentOf(log), out: MagFitResult['compasses'] = []
  for (const [k, { compass, existing, external }] of setup.compasses.entries()) {
    const part = (x: number) => (k + x) / setup.compasses.length
    yield part(0)
    const r = readings(log, compass, existing, external, q.from ?? -Infinity, q.to ?? Infinity), count = r.times.length
    if (count < 10) continue
    const attitude = attitudesAt(log, type, r.times), field = attitude.map((a) => turn(back(a), north)), { weights, coverage } = weightsOf(field)
    yield part(0.2)
    let orientation = existing.orientation, mounted: MagFitResult['compasses'][number]['mounted'], raw = r.raw
    if (r.turned) {
      const fix = q.mounts[compass], { best, ratio } = bestMount(raw, field, weights, fix === 'all'), wrong = best !== orientation && ratio > 2
      mounted = { best, ratio, wrong }
      if (wrong && fix) orientation = best
      const now = mount(orientation)!
      raw = raw.map((v) => turn(now, v))
    }
    yield part(0.4)
    const amps = current && Float64Array.from(r.times, (t) => valueAt(current, t)), every = Math.ceil(count / MOST_POINTS), shown = Array.from({ length: Math.ceil(count / every) }, (_, i) => i * every)
    const evaluated = (values: readonly Vec[]): Pick<MagFitted, 'error' | 'lines'> => {
      const off = values.map((v, i) => Math.hypot(v[0] - field[i]![0], v[1] - field[i]![1], v[2] - field[i]![2]))
      return {
        error: Math.sqrt(off.reduce((s, e, i) => s + weights[i]! * e * e, 0) / count),
        lines: { field: [0, 1, 2].map((a) => Float64Array.from(shown, (i) => values[i]![a]!)), error: Float64Array.from(shown, (i) => off[i]!), heading: Float64Array.from(shown, (i) => headingOff(values[i]!, attitude[i]!, at.declination)) },
      }
    }
    const fits: MagFitted[] = [{ kind: 'existing', motor: false, calibration: existing, ...evaluated(r.used) }]
    for (const [i, motor] of [undefined, ...(amps ? [amps] : [])].entries()) for (const [j, kind] of KINDS.entries()) {
      const c = calibrate(kind, raw, field, weights, motor, orientation)
      fits.push({ kind, motor: motor !== undefined, ...(c && believable(c) && { calibration: c, ...evaluated(raw.map((v, n) => corrected(c, v, motor?.[n]))) }) })
      yield part(0.4 + (0.6 * (i * KINDS.length + j + 1)) / (KINDS.length * 2))
    }
    out.push({ compass, coverage, orientation, ...(mounted && { mounted }), times: Float64Array.from(shown, (i) => r.times[i]!), field: [0, 1, 2].map((a) => Float64Array.from(shown, (i) => field[i]![a]!)), fits })
  }
  if (!out.length) throw new Error('There are too few compass readings')
  const range = current && windowRange(current.times, q.from ?? -Infinity, q.to ?? Infinity), every = range ? Math.max(1, Math.ceil((range[1] - range[0]) / MOST_POINTS)) : 1
  const thin = (x: Float64Array) => x.subarray(...range!).filter((_, i) => i % every === 0)
  return { strength: at.intensity * 1000, declination: at.declination, inclination: at.inclination, compasses: out, ...(current && { current: { x: thin(current.times), y: thin(current.values) } }) }
}
/** How far the heading of a field is from the attitude's, in degrees: leveled by its roll and pitch. */
function headingOff(v: Vec, [w, x, y, z]: Quaternion, declination: number): number {
  const roll = Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)), pitch = Math.asin(Math.max(-1, Math.min(1, 2 * (w * y - z * x)))), yaw = Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z))
  const ahead = Math.cos(pitch) * v[0] + Math.sin(roll) * Math.sin(pitch) * v[1] + Math.cos(roll) * Math.sin(pitch) * v[2], right = Math.sin(roll) * v[2] - Math.cos(roll) * v[1]
  return wrap180((Math.atan2(right, ahead) - yaw) / DEG + declination)
}
