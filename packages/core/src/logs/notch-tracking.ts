/**
 * What the harmonic notches of a flight followed, from its log, as ArduPilot's Filter Review works it out
 * (github.com/ArduPilot/WebTools, FilterReview/tracking, GPL v3).
 */
import { NOTCH_MODE, NOTCH_OPTION, type NotchParams } from './filters.ts'
import type { DataLog } from './format.ts'

/** Values over time, the times in ms and rising. */
export interface Track { times: Float64Array; values: Float64Array }
export interface Tracking {
  /** of all motors, from 0 to 1, and of each */
  throttle?: Track | undefined
  motors: Track[]
  /** RPM of the first and second sensor; -1 where it isn't healthy */
  rpm: (Track | undefined)[]
  /** Hz of each ESC, by its number */
  escs: (Track | undefined)[]
  /** Hz of what the onboard FFT found: the middle of it all, and each peak */
  peak?: Track | undefined
  peaks: Track[]
  /** where the vehicle says each notch was, one track for each of what it followed */
  logged: Track[][]
}
export interface ReviewNotch extends NotchParams { /** INS_HNTCH_ESCMSK; 0 is all */ escMask: number }

const trackOf = (times: readonly number[], values: readonly number[]): Track | undefined => (times.length ? { times: Float64Array.from(times), values: Float64Array.from(values) } : undefined)
type Read = (r: { number: (field: string) => number }) => number
function read(log: DataLog, type: string, value: string | Read): Track | undefined {
  const times: number[] = [], values: number[] = []
  for (const r of log.of(type)) {
    times.push(r.timeMs)
    values.push(typeof value === 'string' ? r.number(value) : value(r))
  }
  return trackOf(times, values)
}
const has = (log: DataLog, type: string, field?: string): boolean => (log.counts.get(type) ?? 0) > 0 && (!field || (log.formats.get(type)?.fields ?? []).some((f) => f === field))
const instancesOf = (log: DataLog, type: string): number[] => (has(log, type) && log.hasInstances(type) ? (log.instances.get(type) ?? []).map(Number).sort((a, b) => a - b) : [])

/** Between the two values around a time, and the first or last outside. */
export function valueAt(t: Track, time: number): number {
  const { times, values } = t, last = times.length - 1
  if (time <= times[0]!) return values[0]!
  if (time >= times[last]!) return values[last]!
  let lo = 0, hi = last
  while (hi - lo > 1) {
    const middle = (lo + hi) >> 1
    if (times[middle]! <= time) lo = middle
    else hi = middle
  }
  const wide = times[hi]! - times[lo]!
  return wide > 0 ? values[lo]! + ((values[hi]! - values[lo]!) * (time - times[lo]!)) / wide : values[hi]!
}

export function trackingOf(log: DataLog, params: ReadonlyMap<string, number>): Tracking {
  const copter = log.firmware === 'ArduCopter2', out: Tracking = { motors: motorThrottles(log, params), rpm: [], escs: [], peaks: [], logged: [] }
  out.throttle = has(log, 'RATE', 'AOut') ? read(log, 'RATE', 'AOut') : copter && has(log, 'CTUN', 'ThO') ? read(log, 'CTUN', 'ThO') : undefined
  const rpms = instancesOf(log, 'RPM')
  out.rpm = [0, 1].map((i) => (rpms.length ? (rpms.includes(i) ? read(log, `RPM[${i}]`, (r) => (r.number('H') === 0 ? -1 : r.number('RPM'))) : undefined) : has(log, 'RPM', `rpm${i + 1}`) ? read(log, 'RPM', `rpm${i + 1}`) : undefined))
  for (const i of instancesOf(log, 'ESC')) out.escs[i] = read(log, `ESC[${i}]`, (r) => r.number('RPM') / 60)
  if (has(log, 'FTN1', 'PkAvg')) out.peak = read(log, 'FTN1', 'PkAvg')
  out.peaks = instancesOf(log, 'FTN2').flatMap((i) => read(log, `FTN2[${i}]`, (r) => {
    // as AP_GyroFFT's get_weighted_freq_hz: by the energy of each axis
    const ex = r.number('EnX'), ey = r.number('EnY'), x = r.number('PkX'), y = r.number('PkY')
    return ex > 0 && ey > 0 ? (x * ex + y * ey) / (ex + ey) : (x + y) / 2
  }) ?? [])
  for (const i of instancesOf(log, 'FTNS')) out.logged[i] = [read(log, `FTNS[${i}]`, 'NF')].flatMap((t) => t ?? [])
  for (const i of instancesOf(log, 'FTN')) {
    if (out.logged[i]?.length) continue
    const many = Math.max(0, ...(read(log, `FTN[${i}]`, 'NDn')?.values ?? []))
    out.logged[i] = Array.from({ length: many }, (_, n) => `NF${n + 1}`).filter((f) => has(log, 'FTN', f)).flatMap((f) => read(log, `FTN[${i}]`, f) ?? [])
  }
  return out
}

/** What a notch follows: tracks, and the first harmonic's place for a value of one. Undefined where the log hasn't got it. */
export interface Followed { tracks: Track[]; place: (value: number) => number }
const still: Track = { times: Float64Array.of(0), values: Float64Array.of(0) }
/** `version` is the firmware's of its filters (VER.FV): from 2 on a notch fades out under its lowest frequency, and isn't held at it. */
export function followed(p: ReviewNotch, t: Tracking, version: number): Followed | undefined {
  // with no reference it stays where it is set, whatever the mode
  if (p.mode === NOTCH_MODE.fixed || p.ref === 0) return { tracks: [still], place: () => (version >= 2 ? Math.abs(p.freq) : p.freq) }
  const each = (p.options & NOTCH_OPTION.multiSource) !== 0, fades = version >= 2, hz = (v: number) => (fades ? Math.abs(v) : Math.max(v, p.freq))
  const some = (tracks: readonly (Track | undefined)[], place: Followed['place']) => {
    const there = tracks.filter((x) => x !== undefined)
    return there.length ? { tracks: there, place } : undefined
  }
  switch (p.mode) {
    case NOTCH_MODE.throttle: {
      const place = (v: number) => {
        const share = Math.sqrt(Math.max(0, v) / p.ref)
        return fades ? Math.abs(p.freq * share) : p.freq * Math.max(p.minRatio, share)
      }
      return each ? (fades ? some(t.motors, place) : undefined) : some([t.throttle], place)
    }
    case NOTCH_MODE.rpm1:
    case NOTCH_MODE.rpm2:
      return some([t.rpm[p.mode === NOTCH_MODE.rpm1 ? 0 : 1]], (v) => (v > 0 ? hz((v * p.ref) / 60) : fades ? 0 : p.freq))
    case NOTCH_MODE.esc: {
      const on = t.escs.filter((_, i) => p.escMask === 0 || (p.escMask & (1 << i)) !== 0)
      return each ? some(on, hz) : some([meanOf(on)], (v) => hz(v * p.ref))
    }
    case NOTCH_MODE.fft: return each ? some(t.peaks, hz) : some([t.peak], hz)
    default: return undefined
  }
}
/** The mean of several, at the times of the one with the most. */
export function meanOf(tracks: readonly (Track | undefined)[]): Track | undefined {
  const there = tracks.filter((x) => x !== undefined)
  if (there.length < 2) return there[0]
  const { times } = there.reduce((a, b) => (b.times.length > a.times.length ? b : a))
  return { times, values: times.map((time) => there.reduce((n, t) => n + valueAt(t, time), 0) / there.length) }
}

// ---- the throttle of each motor, from its output ----

const MOTOR1 = 33, MOTOR9 = 82
const isMotor = (f: number | undefined): boolean => f !== undefined && ((f >= MOTOR1 && f <= 40) || (f >= MOTOR9 && f <= 85))
const functionOf = (motor: number): number => (motor < 8 ? MOTOR1 + motor : MOTOR9 + motor - 8)
/** the motors of each frame class, and how many outputs it has for them: some have servos among them */
const FRAMES: Readonly<Record<number, readonly [outputs: number, motors?: readonly number[]]>> = {
  1: [4], 2: [6], 3: [8], 4: [8], 5: [6], 7: [4, [0, 1, 3]], 8: [6, [5, 6]], 9: [6, [5, 6]], 12: [12], 14: [10],
}
/** frames that say by a script how many they have, and the tailsitter, which has throttles for its motors */
const ANY = [15, 16, 17], TAILSITTER = 10, TAIL_THROTTLES = [73, 74]
/** As much of the air's density at sea level as there is so high, in the lowest layer of the 1976 atmosphere: higher up it is not corrected for. */
function airDensity(altitude: number): number {
  const height = (6356.766e3 * altitude) / (6356.766e3 + altitude), lapse = -6.5e-3, temperature = 320.65 + lapse * (height + 5000)
  return height < 11_000 ? (1.930467 * (temperature / 320.65) ** -(9.80665 / (lapse * 287.053072) + 1)) / 1.225 : 0
}
const clamp = (x: number, low: number, high: number) => Math.min(Math.max(x, low), high)
/** Empty where the log or its parameters lack something it takes: each output, the battery and the barometer. */
function motorThrottles(log: DataLog, params: ReadonlyMap<string, number>): Track[] {
  if (!has(log, 'RCOU')) return []
  const functions = Array.from({ length: 32 }, (_, i) => params.get(`SERVO${i + 1}_FUNCTION`)), count = functions.filter(isMotor).length
  const frame = params.get('FRAME_CLASS') ?? params.get('Q_FRAME_CLASS') ?? 0, known = FRAMES[frame]
  if (known && count !== known[0]) return []
  const motors = frame === TAILSITTER ? TAIL_THROTTLES : (known?.[1] ?? Array.from({ length: known?.[0] ?? (ANY.includes(frame) ? count : 0) }, (_, i) => i)).map(functionOf)
  if (!motors.length || motors.some((f) => !functions.includes(f))) return []
  const get = (name: string) => params.get(`MOT_${name}`) ?? params.get(`Q_M_${name}`)
  const [expoSet, spinMax, spinMin, pwmMin, pwmMax, voltMin, voltMax, battery] = ['THST_EXPO', 'SPIN_MAX', 'SPIN_MIN', 'PWM_MIN', 'PWM_MAX', 'BAT_VOLT_MIN', 'BAT_VOLT_MAX', 'BAT_IDX'].map(get)
  if (expoSet === undefined || spinMax === undefined || spinMin === undefined || pwmMin === undefined || pwmMax === undefined || voltMin === undefined || voltMax === undefined || battery === undefined) return []
  const expo = clamp(expoSet, -1, 1), raw = ((get('OPTIONS') ?? 0) & 1) !== 0, compensated = voltMax > 0 && voltMin < voltMax
  const baro = params.get('BARO_PRIMARY') ?? 0
  if (!instancesOf(log, 'BARO').includes(baro) || (compensated && !instancesOf(log, 'BAT').includes(battery))) return []
  const air = read(log, `BARO[${baro}]`, (r) => {
    const share = airDensity(r.number('Alt'))
    return share > 0.3 && share < 1.5 ? 1 / clamp(share, 0.5, 1.25) : 1
  })
  const volts = compensated ? read(log, `BAT[${battery}]`, (r) => {
    // the resting voltage is never under the measured one (AP_BattMonitor_Backend::voltage_resting_estimate)
    const v = raw ? r.number('Volt') : Math.max(r.number('Volt'), r.number('VoltR'))
    return v < 0.25 * voltMin ? 1 : clamp(v, voltMin, voltMax) / voltMax
  }) : undefined
  const lift = volts && { times: volts.times, values: volts.values.map((v) => (v === 1 ? 1 : v * (1 - expo) + expo * v * v)) }
  if (!air || (compensated && !volts)) return []
  return motors.flatMap((f) => {
    const channel = functions.indexOf(f) + 1, type = channel <= 14 ? 'RCOU' : channel <= 18 ? 'RCO2' : 'RCO3'
    const pwm = has(log, type, `C${channel}`) ? read(log, type, `C${channel}`) : undefined
    if (!pwm) return []
    return [{
      times: pwm.times, values: pwm.values.map((out, i) => {
        const time = pwm.times[i]!, v = volts ? valueAt(volts, time) : 1, most = lift ? valueAt(lift, time) : 1
        const throttle = clamp(((out - pwmMin) / (pwmMax - pwmMin) - spinMin) / (spinMax - spinMin), 0, 1) * v
        // AP_MotorsMulticopter's thrust curve, undone
        const thrust = expo === 0 ? throttle / most : clamp(((throttle * 2 * expo - (expo - 1)) ** 2 - (1 - expo) ** 2) / (4 * expo * most), 0, 1)
        return thrust / (most <= 0 ? 1 : valueAt(air, time) / most)
      }),
    }]
  })
}
