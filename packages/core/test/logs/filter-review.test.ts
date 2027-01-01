import { describe, expect, it } from 'vitest'
import type { FilterSettings } from '../../src/api/services-logs.ts'
import { BinLog } from '../../src/logs/bin.ts'
import { drain } from '../../src/logs/format.ts'
import { filterReview, foldDown, gyroInfo, gyroSpectrogram, gyroWindows } from '../../src/logs/filter-review.ts'
import { followed, trackingOf, valueAt, type ReviewNotch } from '../../src/logs/notch-tracking.ts'
import { paramValues } from '../../src/logs/query.ts'
import { LogWriter } from './writer.ts'

const notch = (o: Partial<ReviewNotch> = {}): ReviewNotch => ({ enable: 1, mode: 1, freq: 80, bandwidth: 40, attenuation: 40, ref: 0.25, minRatio: 1, harmonics: 3, options: 0, escMask: 0, ...o })
const settings = (version: number, ...notches: ReviewNotch[]): FilterSettings => ({ lowPass: 40, version, notches })
const PARAMS: Record<string, number> = {
  SERVO1_FUNCTION: 33, SERVO2_FUNCTION: 34, SERVO3_FUNCTION: 35, SERVO4_FUNCTION: 36, FRAME_CLASS: 1, MOT_THST_EXPO: 0.65, MOT_SPIN_MAX: 0.95, MOT_SPIN_MIN: 0.15, MOT_PWM_MIN: 1000, MOT_PWM_MAX: 2000,
  MOT_BAT_VOLT_MIN: 13.2, MOT_BAT_VOLT_MAX: 16.8, MOT_BAT_IDX: 0, BARO_PRIMARY: 0, INS_GYR_ID: 1, INS_RAW_LOG_OPT: 8,
}
/** What notches can follow, ten times a second from 10 s on, and 4 s of a gyro: a vibration at 100 Hz, and a tenth of it after the filters. */
function flight(): BinLog {
  const w = new LogWriter()
  w.define(10, 'PARM', 'QNf', 'TimeUS,Name,Value').define(11, 'RATE', 'Qd', 'TimeUS,AOut').define(12, 'RCOU', 'QHHHH', 'TimeUS,C1,C2,C3,C4').define(13, 'BAT', 'QBdd', 'TimeUS,Inst,Volt,VoltR')
  w.define(14, 'BARO', 'QBd', 'TimeUS,I,Alt').define(15, 'ESC', 'QBd', 'TimeUS,Instance,RPM').define(16, 'RPM', 'QBdB', 'TimeUS,I,RPM,H').define(17, 'FTN1', 'Qd', 'TimeUS,PkAvg').define(18, 'FTN2', 'QBdddd', 'TimeUS,Id,PkX,PkY,EnX,EnY')
  w.define(19, 'GYR', 'QBQddd', 'TimeUS,I,SampleUS,GyrX,GyrY,GyrZ').define(20, 'MSG', 'QZ', 'TimeUS,Message').define(21, 'VER', 'QB', 'TimeUS,FV')
  w.define(177, 'UNIT', 'QbZ', 'TimeUS,Id,Label').define(179, 'FMTU', 'QBNN', 'TimeUS,FmtType,UnitIds,MultIds')
  for (const [type, units] of [[13, 's#--'], [14, 's#-'], [15, 's#-'], [16, 's#--'], [18, 's#----'], [19, 's#s---']] as const) w.write('FMTU', 0, type, units, 'F'.padEnd(units.length, '-'))
  w.write('MSG', 0, 'ArduCopter V4.6.0 (1234abcd)').write('VER', 0, 4)
  for (const [name, value] of Object.entries(PARAMS)) w.write('PARM', 0, name, value)
  for (let i = 0; i < 20; i++) {
    const at = 10e6 + i * 1e5
    w.write('RATE', at, 0.2 + i * 0.01).write('RCOU', at, 1300 + i * 10, 1350 + i * 8, 1400, 1500 - i * 5).write('BAT', at, 0, 16 - i * 0.05, 16.2 - i * 0.04).write('BARO', at, 0, 1500 + i)
    w.write('ESC', at, 0, 4800 + i * 30).write('ESC', at, 1, 5400 - i * 20).write('ESC', at, 3, 6000).write('RPM', at, 0, 3000 + i * 50, i === 5 ? 0 : 1).write('FTN1', at, 95 + i).write('FTN2', at, 0, 90, 100 + i, 2, 1)
  }
  for (let i = 0; i < 8000; i++) {
    const at = 12e6 + i * 500, x = Math.sin((2 * Math.PI * 100 * i) / 2000)
    for (const [gyro, k] of [[0, 1], [1, 0.1]] as const) w.write('GYR', at, gyro, at, x * k, x * k * 2, 0)
  }
  return BinLog.from(w.toArray())
}
const log = flight(), info = gyroInfo(log), tracking = trackingOf(log, paramValues(log))
const windows = (after: boolean) => drain(gyroWindows(log, info.sources.find((s) => s.after === after)!, 1024))
const near = (got: readonly number[], wanted: readonly number[], by = 1e-6) => got.forEach((x, i) => expect(Math.abs(x - wanted[i]!), `${i}: ${x} for ${wanted[i]}`).toBeLessThan(Math.max(1e-12, Math.abs(wanted[i]!) * by)))

describe('the filters of a flight', () => {
  // the numbers are those of ArduPilot's own Filter Review for the same log: where a notch is at 10.05, 10.55 and 11.23 s, and its gain and phase at the second
  it.each([
    ['throttle v1', 1, notch({ mode: 1, freq: 80, ref: 0.25, minRatio: 1, harmonics: 3, options: 0, escMask: 0 }),
      [[80], [80.7960395], [90.9329423]],
      [0.994870153, 0.458615265, 0.029282706, 0.0651686075, 0.00906493522, 0.00725856939, 0.0000992606529], [-26.7036108, -148.022541, -233.226006, -160.041327, -65.8255441, -153.921691, -177.185766]],
    ['throttle fades v4', 4, notch({ mode: 1, freq: 80, ref: 0.5, minRatio: 1, harmonics: 3, options: 1, escMask: 0 }),
      [[51.2249939], [57.1314274], [64.2993002]],
      [0.995822713, 0.481709088, 0.0149673441, 0.00558556309, 0.0426158159, 0.0074030901, 0.000099280276], [-27.5869895, -155.304389, -243.500602, 21.9403575, -97.9449169, -156.888423, -177.435386]],
    ['motors v4', 4, notch({ mode: 1, freq: 80, ref: 0.25, minRatio: 1, harmonics: 5, options: 34, escMask: 0 }),
      [[44.1008931, 52.608352, 60.2578726, 75.8491523], [52.3368028, 58.7644852, 59.7366109, 71.2627571], [62.6740937, 66.6482344, 59.0265356, 65.1051577]],
      [0.986637578, 0.292750946, 0.000239832204, 0.0402850503, 0.0174157297, 0.00512875877, 0.0000990106299], [-39.1579109, -231.284952, -285.296417, -106.639491, -220.096323, -72.6635116, -169.925456]],
    ['rpm v1', 1, notch({ mode: 2, freq: 60, ref: 1, minRatio: 1, harmonics: 3, options: 0, escMask: 0 }),
      [[60], [60], [60.25]],
      [0.985742257, 0.201249939, 0.100330711, 0.000948588578, 0.0332539443, 0.00725559692, 0.0000992560926], [-32.5732026, -194.824127, -121.390851, -123.994432, -95.2575764, -153.645582, -177.055568]],
    ['rpm v4', 4, notch({ mode: 2, freq: 60, ref: 2, minRatio: 0.5, harmonics: 3, options: 0, escMask: 0 }),
      [[100.833333], [54.9833333], [120.5]],
      [0.979514761, 0.0953887525, 0.0931728302, 0.0179196787, 0.035377465, 0.00724785264, 0.0000992539572], [-35.2946425, -210.964535, -135.942221, -48.3579227, -98.4386517, -153.307038, -176.99772]],
    ['esc mean v4', 4, notch({ mode: 3, freq: 80, ref: 1, minRatio: 1, harmonics: 3, options: 0, escMask: 3 }),
      [[85.0416667], [85.4583333], [86.025]],
      [0.995572881, 0.479465273, 0.0784259865, 0.0696586326, 0.00115480672, 0.00725479323, 0.0000992611817], [-25.9930115, -142.341668, -221.685417, -150.729294, -205.099534, -153.815808, -177.201704]],
    ['esc each v4', 4, notch({ mode: 3, freq: 80, ref: 1, minRatio: 1, harmonics: 257, options: 66, escMask: 0 }),
      [[80.25, 89.8333333, 100], [82.75, 88.1666667, 100], [86.15, 85.9, 100]],
      [0.997244424, 0.515094694, 0.0293252986, 0.0872942409, 0.0511104335, 0.00744445299, 8.88219682e-7], [-29.7907648, -173.405391, -497.115563, -18.1600797, -112.169687, -176.407809, -143.68651]],
    ['fft v3', 3, notch({ mode: 4, freq: 80, ref: 1, minRatio: 1, harmonics: 3, options: 16, escMask: 0 }),
      [[95.5], [100.5], [107.3]],
      [0.997715404, 0.531019658, 0.226708343, 0.0864288572, 0.0418154596, 0.00742036181, 0.0000992859793], [-24.0944365, -128.957543, -190.063524, -111.407731, -203.49706, -154.437895, -177.38996]],
    ['peaks v3', 3, notch({ mode: 4, freq: 80, ref: 1, minRatio: 1, harmonics: 3, options: 2, escMask: 0 }),
      [[93.5], [95.1666667], [97.4333333]],
      [0.996511092, 0.505207578, 0.159717308, 0.0690573397, 0.0221804152, 0.00724231444, 0.0000992619734], [-24.8624853, -133.745769, -197.183626, -133.258687, -202.850657, -153.436683, -177.226229]],
  ] as [string, number, ReviewNotch, number[][], number[], number[]][])('%s', (_, version, p, places, gain, phase) => {
    const by = followed(p, tracking, version)!, at = [10_050, 10_550, 11_230], freq = [10, 50, 78, 120, 170, 400, 900]
    for (const [i, t] of at.entries()) near(by.tracks.map((x) => by.place(valueAt(x, t))), places[i]!)
    const one = drain(filterReview({ kind: 'raw', rate: 2000, size: 64, times: Float64Array.of(at[1]!), axes: [0, 1, 2].map(() => new Float32Array(33)), from: 0, to: 20_000, correction: windows(false).correction }, undefined, settings(version, p), tracking))
    const reads = (y: Float64Array) => freq.map((f) => y[Math.round(f / one.bode.freq[0]!) - 1]!)
    near(reads(one.bode.gain.mean), gain)
    const late = reads(one.bode.phase.mean)
    // turned round whole is the same
    for (const [i, f] of freq.entries()) expect(Math.abs((((late[i]! - phase[i]!) % 360) + 540) % 360 - 180), `${f} Hz`).toBeLessThan(1e-4)
  })
  it('has none of what the log has not', () => {
    expect(followed(notch({ mode: 5 }), tracking, 4)).toBeUndefined()
    // the throttle of each motor came with the second version
    expect(followed(notch({ options: 2 }), tracking, 1)).toBeUndefined()
    const r = drain(filterReview(windows(false), undefined, settings(4, notch({ mode: 5 }), notch({ enable: 0 })), tracking))
    expect(r.notches).toEqual([{ missing: true, lines: [], harmonics: [] }, null])
  })
  it('tells the gyros before the filters from those after', () => {
    expect(info.sources.map((s) => [s.kind, s.sensor, s.after, s.rate])).toEqual([['raw', 0, false, 2000], ['raw', 0, true, 2000]])
    expect(info.version).toBe(4)
  })
  it('shows what was there before, after, and would be after others', () => {
    const r = drain(filterReview(windows(false), windows(true), settings(4, notch({ mode: 0, freq: 100, attenuation: 40, harmonics: 1 })), tracking)), at = Math.round(100 / (2000 / 1024))
    const top = (x: Float64Array) => Math.max(...x.subarray(at - 2, at + 3))
    expect(top(r.before!.amplitude[0]!)).toBeCloseTo(1, 1)
    expect(top(r.before!.amplitude[1]!) / top(r.before!.amplitude[0]!)).toBeCloseTo(2, 5)
    expect(top(r.after!.amplitude[0]!) / top(r.before!.amplitude[0]!)).toBeCloseTo(0.1, 5)
    expect(top(r.estimate!.amplitude[0]!)).toBeLessThan(0.02)
    expect(r.usable).toBeGreaterThan(0.95)
    expect(r.notches[0]!.harmonics).toEqual([{ harmonic: 1, least: 100, mean: 100, from: 100, to: 100 }])
  })
  it('draws an axis over time, before and after', () => {
    const w = windows(false), r = drain(gyroSpectrogram(w, 0)), f = drain(gyroSpectrogram(w, 0, settings(4, notch({ mode: 0, freq: 100, harmonics: 1 })), tracking)), at = Math.round(100 / (2000 / 1024))
    expect([r.times.length, r.freq.length]).toEqual([14, 513])
    expect(r.db[at]!).toBeGreaterThan(-3)
    expect(f.db[at]!).toBeLessThan(r.db[at]! - 30)
  })
  it('looks at the flight only where there are samples in it', () => {
    const of = (batch: number) => {
      const w = new LogWriter()
      w.define(10, 'RATE', 'Qd', 'TimeUS,AOut').define(11, 'ISBH', 'QHBBHHQf', 'TimeUS,N,type,instance,mul,smp_cnt,SampleUS,smp_rate')
      if (batch < 10) w.write('ISBH', batch * 1e6, 0, 1, 0, 938, 1024, batch * 1e6, 1000)
      for (let i = 10; i <= 20; i++) {
        w.write('RATE', i * 1e6, 0.3)
        if (batch === i) w.write('ISBH', i * 1e6, 0, 1, 0, 938, 1024, i * 1e6, 1000)
      }
      return gyroInfo(BinLog.from(w.toArray())).flight
    }
    expect(of(15)).toEqual([11_000, 19_000])
    expect(of(3)).toBeUndefined()
    expect(drain(filterReview(windows(false), undefined, settings(4), tracking, 0, 1)).empty).toBe(true)
    expect(drain(filterReview(windows(false), undefined, settings(4), tracking)).empty).toBeUndefined()
  })
  it('folds down what a slower loop sees', () => {
    const freq = Float64Array.from({ length: 101 }, (_, i) => i * 10), x = new Float64Array(101)
    x[30] = 1
    const all = foldDown(freq, x, 400, false), peak = all.x.indexOf(Math.max(...all.x))
    expect(all.freq.at(-1)).toBe(200)
    expect(all.freq[peak]).toBeCloseTo(100, 5)
    x.fill(0)[5] = 1
    expect(Math.max(...foldDown(freq, x, 400, true).x)).toBe(0)
  })
})
