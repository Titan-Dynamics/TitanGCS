import { describe, expect, it } from 'vitest'
import { chained, decibels, frequencySteps, harmonicNotch, lowPass, notchFrequency, pidTransfer, respond, through, unwrapPhase, type NotchParams, type Tracked } from '../../src/logs/filters.ts'

// the numbers are ArduPilot's own Filter Tool's for the same parameters
const now: Tracked = { throttle: 0.3, rpm1: 4800, rpm2: 7200, escRpm: 5400, motors: 4 }
const notch = (o: Partial<NotchParams> = {}): NotchParams => ({ enable: 1, mode: 0, freq: 80, bandwidth: 40, attenuation: 40, ref: 1, minRatio: 1, harmonics: 3, options: 0, ...o })
const AT = [0.1, 5, 20, 60, 79.9, 80, 120, 160, 400, 900]
const gyro = (...notches: NotchParams[]) => ({ rate: 2000, transfer: chained([...notches.flatMap((p) => harmonicNotch(2000, p, now)), lowPass(2000, 40)!].map(through)) })
const near = (got: readonly number[], wanted: readonly number[]) => got.forEach((x, i) => expect(Math.abs(x - wanted[i]!), `${i}: ${x} for ${wanted[i]}`).toBeLessThan(1e-6 * Math.max(1, Math.abs(wanted[i]!))))

describe("a gyro's filters", () => {
  it.each([
    ['a fixed notch with two harmonics', [notch()],
      [0.9999996733, 0.9990573027, 0.9563438204, 0.2791011837, 0.002460102216, 0.002251309634, 0.06403314021, 0.0005605100711, 0.007259071392, 0.0000992605507],
      [-0.2636903884, -13.24471837, -56.07553615, -178.6215043, 179.5173464, -157.3987388, -161.7341214, -139.2385977, -153.9346146, -177.1827136]],
    ['a double notch that follows the throttle', [notch({ mode: 1, ref: 0.2, minRatio: 0.7, options: 1 })],
      [0.9999999408, 0.9997300343, 0.9677910851, 0.386069976, 0.1877024579, 0.1867438609, 0.08176797997, 0.04583609301, 0.007380376724, 0.00009928076655],
      [-0.2391964698, -12.01560156, -50.87995593, -152.0007647, 157.2997661, 156.9296922, -120.7558327, 170.368842, -154.3090082, -177.3554698]],
    ['a notch for each motor, and a triple one that follows RPM1', [notch({ mode: 3, freq: 60, bandwidth: 30, harmonics: 5, options: 2 }), notch({ mode: 2, freq: 50, bandwidth: 25, options: 16, harmonics: 1 })],
      [0.9999996133, 0.9989071415, 0.953939641, 0.2689032727, 0.00001795455684, 0.000006888304292, 0.05166148025, 0.0420767707, 0.005724762465, 0.00009914329647],
      [-0.3457186379, -17.35649444, -73.17830957, 97.35896398, -88.78232507, -26.0656157, -48.00147956, -151.0264453, -72.16656022, -170.9731515]],
    ['eight harmonics of RPM2', [notch({ mode: 5, freq: 100, bandwidth: 50, harmonics: 255 })],
      [0.999999895, 0.9996154768, 0.9660208345, 0.3824290082, 0.2064433408, 0.205782208, 0.001016061364, 0.04007227494, 0.002387341969, 0.00008759322349],
      [-0.2521387448, -12.66121597, -53.36681844, -154.855339, 170.999495, 170.8289615, 169.3950622, 179.5242985, -162.4953311, -128.9034328]],
  ])('%s', (_, notches, gain, phase) => {
    const r = respond(AT, [gyro(...notches)])
    near(r.gain, gain)
    near(r.phase, phase)
  })
  it('a phase without its jumps', () => {
    const freq = frequencySteps(0.1, 1000), out = unwrapPhase(respond(freq, [gyro(notch())]).phase)
    expect(freq).toHaveLength(10_000)
    near([599, 798, 799, 1199, 1599, 3999].map((i) => out[i]!), [-178.6215043, -180.4826536, -157.3987388, -161.7341214, -139.2385977, -153.9346146])
  })
  it('without a reference a notch stays where it is set', () => {
    for (const mode of [1, 2, 3, 5]) expect(notchFrequency(notch({ mode, ref: 0 }), now)).toBe(80)
  })
  it('one that is off changes nothing', () => {
    expect(harmonicNotch(2000, notch({ enable: 0 }), now)).toEqual([])
    expect(lowPass(2000, 0)).toBeUndefined()
  })
})
describe('a rate controller', () => {
  const at = [0.05, 1, 10, 50, 150], c = pidTransfer(400, { p: 0.135, i: 0.135, d: 0.0036, errorFilter: 2.5, dFilter: 20 })
  const of = (transfer: typeof c.all) => respond(at, [{ rate: 400, transfer }])
  it('answers as the parts of it do together', () => {
    near(of(c.all).gain, [0.4493046627, 0.1263742663, 0.06851275351, 0.02521615304, 0.01095009516])
    near(of(c.all).phase, [-73.64101815, -21.29410746, -36.09924501, -51.55021676, -19.65980868])
    near(of(c.p).gain, [0.1349719485, 0.1250064431, 0.0321847062, 0.006785946975, 0.002813777692])
    near(of(c.i).gain, [0.4296290666, 0.01989559787, 0.0005127625086, 0.0000221656675, 0.000003807013785])
    near(of(c.d).gain, [0.001130733679, 0.02091049446, 0.04674924819, 0.01867543055, 0.00813616211])
    near(of(c.d).phase, [88.68850728, 64.95013515, -11.8531754, -46.69207636, -18.82454525])
  })
  it('in decibels', () => expect(decibels(0.5)).toBeCloseTo(-6.0206, 4))
})
