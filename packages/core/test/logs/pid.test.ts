import { describe, expect, it } from 'vitest'
import { BinLog } from '../../src/logs/bin.ts'
import { drain } from '../../src/logs/format.ts'
import { batchesOf, pidData, pidReview, pidSources, pidSpectrogram, stepStats, type PidData } from '../../src/logs/pid.ts'
import { LogWriter } from './writer.ts'

/** Steps of the target, and a rate that follows them with a lag, which is another from 8 s on. Half a second is missing at 12.5 s. */
function samples(): { times: Float64Array; Tar: Float64Array; Act: Float64Array } {
  const n = 8000, rate = 400, times = new Float64Array(n), Tar = new Float64Array(n), Act = new Float64Array(n)
  for (let i = 0, y = 0, v = 0; i < n; i++) {
    const step = Math.floor(i / 300), x = (step % 2 ? 1 : -1) * (40 + (step % 5) * 15), w = i < 3200 ? 50 : 35, z = i < 3200 ? 0.5 : 0.8
    v += (w * w * (x - y) - 2 * z * w * v) / rate
    y += v / rate
    times[i] = (i / rate + (i >= 5000 ? 0.5 : 0)) * 1000
    Tar[i] = x
    Act[i] = y
  }
  return { times, Tar, Act }
}
const near = (got: readonly number[], wanted: readonly number[]) => got.forEach((x, i) => expect(Math.abs(x / wanted[i]! - 1), `${i}: ${x} for ${wanted[i]}`).toBeLessThan(1e-6))

describe('how a rate controller follows its target', () => {
  const { times, Tar, Act } = samples(), sets = [{ from: -Infinity, to: 8000, values: { P: 0.1 } }, { from: 8000, to: Infinity, values: { P: 0.2 } }]
  const data: PidData = {
    axis: { id: 'PIDR', type: 'PIDR', name: 'Roll', unit: 'deg/s', prefix: 'ATC_RAT_RLL_', from: 0, to: times.at(-1)!, keys: ['Tar', 'Act'], sets },
    times, values: { Tar, Act }, batches: batchesOf(times, sets),
  }
  const all = drain(pidReview(data, 512))

  it('splits the samples at a hole and where the values change', () => {
    expect(data.batches.map(({ set, start, end }) => [set, start, end])).toEqual([[0, 0, 3201], [1, 3201, 5000], [1, 5000, 7999]])
    near(data.batches.map((b) => b.rate), [400, 400, 400])
  })
  // the numbers are those of ArduPilot's own PID Review for the same samples
  it('has the same spectra and answers to a step as ArduPilot has', () => {
    const at = [0, 1, 3, 10, 60], steps = [5, 20, 40, 80, 150], [a, b] = all.sets
    expect([a!.windows, b!.windows, a!.step!.count, b!.step!.count]).toEqual([11, 16, 85, 119])
    near(at.map((i) => a!.amplitude.Act![i]!), [40.3336242, 88.9438891, 26.8808388, 6.62074436, 0.0331609482])
    near(at.map((i) => b!.amplitude.Act![i]!), [38.5206383, 90.8468604, 25.8696974, 3.05948747, 0.0171683686])
    // as power for each Hz: the squares by the window's energy, half as they are a peak's, in bins of 400 / 512 Hz
    near(at.map((i) => a!.power.Act![i]!), [549.934064, 2087.03751, 186.005776, 11.6341468, 0.000295237751].map((v) => (v * 1.63459022 ** 2 * 0.5) / (400 / 512)))
    near(steps.map((i) => a!.step!.mean[i]!), [0.236818756, 1.02090412, 0.998790357, 0.939434364, 0.930903165])
    near(steps.map((i) => b!.step!.mean[i]!), [0.121665285, 0.632274665, 0.933082935, 0.916303212, 0.858187852])
  })
  it('says how fast it rises, how far it goes over and when it is calm', () => {
    const [a, b] = all.sets.map((s) => s!.step!.stats!)
    near([a!.final, a!.rise!, a!.peak!, a!.peakTime!, a!.overshoot!, a!.settling!], [0.934942562, 0.03, 1.0983879, 0.0675, 17.4818588, 0.105])
    near([b!.final, b!.rise!, b!.peak!, b!.peakTime!, b!.overshoot!, b!.settling!], [0.877824569, 0.0575, 0.957654299, 0.13, 9.09404144, 0.1925])
    expect(stepStats(new Float64Array(200), 400)).toEqual({ final: 0 })
    expect(stepStats(new Float64Array(20), 400)).toBeUndefined()
  })
  it('looks at a part of the time alone', () => {
    const part = drain(pidReview(data, 512, 9000, 12000))
    expect(part.sets[0]?.windows ?? 0).toBeLessThan(3)
    expect(part.sets[1]!.windows).toBeLessThan(all.sets[1]!.windows)
  })
  it('has nothing for values that no window fits in', () => expect(drain(pidReview(data, 4096)).sets).toEqual([null, null]))
  it('draws a signal over time', () => {
    const s = drain(pidSpectrogram(data, 'Act', 512))
    expect([s.times.length, s.freq.length, s.db.length]).toEqual([27, 257, 27 * 257])
    near([s.times[0]!, s.freq[256]!], [640, 200])
  })

  it('reads the controllers of a log, and the values they had', () => {
    const w = new LogWriter().define(10, 'PARM', 'QNff', 'TimeUS,Name,Value,Default').define(11, 'PIDR', 'Qfffffff', 'TimeUS,Tar,Act,Err,P,I,D,FF')
      .define(12, 'RATE', 'Qfff', 'TimeUS,RDes,R,ROut').define(13, 'PIDY', 'Qfffffff', 'TimeUS,Tar,Act,Err,P,I,D,FF')
    const set = (ms: number, name: string, value: number) => w.write('PARM', ms * 1000, name, value, 0)
    for (const [name, value] of [['ATC_RAT_RLL_P', 0.125], ['ATC_RAT_RLL_D', 0.5], ['ATC_RAT_RLL_FLTT', 20], ['ATC_RAT_RLL_PDMX', 1]] as const) set(0, name, value)
    for (let i = 0; i < 2000; i++) {
      // two values one after the other are one change
      if (i === 1000) set(2500, 'ATC_RAT_RLL_P', 0.25)
      if (i === 1100) set(2750, 'ATC_RAT_RLL_D', 0.75)
      w.write('PIDR', i * 2500, 1, 0.5, 0.5, 1, 2, 3, 4).write('RATE', i * 2500, 30, 20, 0.5).write('PIDY', i * 2500, 1, 1, 0, 0, 0, 0, 0)
    }
    const log = BinLog.from(w.toArray())
    // yaw has no parameters in it
    expect(pidSources(log)).toEqual([{ id: 'PIDR', type: 'PIDR', name: 'Roll' }, { id: 'RATER', type: 'RATE', name: 'Roll' }])
    const { axis, values, batches } = drain(pidData(log, 'PIDR'))
    expect(axis.sets).toEqual([
      { from: -Infinity, to: 2500, values: { P: 0.125, D: 0.5, FLTT: 20 }, longest: 1001 },
      { from: 2750, to: Infinity, values: { P: 0.25, D: 0.75, FLTT: 20 }, longest: 899 },
    ])
    expect(batches.map((b) => b.start)).toEqual([0, 1100])
    expect(axis.keys).toEqual(['Tar', 'Act', 'Err', 'P', 'I', 'D', 'FF', 'Out'])
    near([values.Tar![5]!, values.Act![5]!, values.P![5]!, values.Out![5]!], [180 / Math.PI, 90 / Math.PI, 1, 10])
    const rate = drain(pidData(log, 'RATER'))
    expect([rate.axis.keys, rate.values.Tar![5], rate.values.Act![5], rate.values.Out![5]]).toEqual([['Tar', 'Act', 'Out'], 30, 20, 0.5])
    expect(() => drain(pidData(log, 'PIDP'))).toThrow()
  })
})
