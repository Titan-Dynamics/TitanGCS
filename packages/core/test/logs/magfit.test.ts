import { describe, expect, it } from 'vitest'
import type { MagFitted, Three } from '../../src/api/services-logs.ts'
import { BinLog } from '../../src/logs/bin.ts'
import { magneticField } from '../../src/logs/expression.ts'
import { drain } from '../../src/logs/format.ts'
import { calibrationParams, magFit, magSetup } from '../../src/logs/magfit.ts'
import { LogWriter } from './writer.ts'

type Q = [number, number, number, number]
const quaternion = (r: number, p: number, y: number): Q => {
  const [a, b, c, d, e, f] = [Math.cos(r / 2), Math.cos(p / 2), Math.cos(y / 2), Math.sin(r / 2), Math.sin(p / 2), Math.sin(y / 2)]
  return [a * b * c + d * e * f, d * b * c - a * e * f, a * e * c + d * b * f, a * b * f - d * e * c]
}
const turn = ([w, x, y, z]: Q, v: Three): Three => {
  const a = 2 * (y * v[2] - z * v[1]), b = 2 * (z * v[0] - x * v[2]), c = 2 * (x * v[1] - y * v[0])
  return [v[0] + w * a + y * c - z * b, v[1] + w * b + z * a - x * c, v[2] + w * c + x * b - y * a]
}
const PLACE = { lat: 47.4, lng: 8.5 }
/** 40 s of turns with two compasses that are off, and that the battery's current pulls at. The first is mounted a quarter turn from what it is set to. */
function flight(): BinLog {
  const w = new LogWriter(), m = magneticField(PLACE.lat, PLACE.lng)!, rad = Math.PI / 180, north = turn(quaternion(0, -m.inclination * rad, m.declination * rad), [m.intensity * 1000, 0, 0])
  w.define(10, 'PARM', 'QNf', 'TimeUS,Name,Value').define(11, 'MAG', 'QBdddddddddB', 'TimeUS,I,MagX,MagY,MagZ,OfsX,OfsY,OfsZ,MOX,MOY,MOZ,Health').define(12, 'XKQ', 'QBdddd', 'TimeUS,C,Q1,Q2,Q3,Q4').define(13, 'BAT', 'QBd', 'TimeUS,Inst,Curr')
  w.define(177, 'UNIT', 'QbZ', 'TimeUS,Id,Label').define(179, 'FMTU', 'QBNN', 'TimeUS,FmtType,UnitIds,MultIds')
  for (const [type, n] of [[11, 12], [12, 6], [13, 3]] as const) w.write('FMTU', 0, type, 's#'.padEnd(n, '-'), 'F'.padEnd(n, '-'))
  const params: Record<string, number> = { AHRS_EKF_TYPE: 3, EK3_PRIMARY: 0, AHRS_ORIGIN_LAT: PLACE.lat, AHRS_ORIGIN_LON: PLACE.lng, COMPASS_EXTERNAL: 1, COMPASS_ORIENT: 2, COMPASS_SCALE: 1.04 }
  const three = (name: string, v: Three) => ['X', 'Y', 'Z'].forEach((a, i) => { params[`COMPASS_${name}_${a}`] = v[i]! })
  three('OFS', [20, -35, 12]); three('DIA', [1.05, 0.97, 1.01]); three('ODI', [0.02, -0.01, 0.03]); three('OFS2', [-60, 5, 40])
  for (const [name, value] of Object.entries(params)) w.write('PARM', 0, name, value)
  for (let i = 0; i < 400; i++) {
    const at = 10e6 + i * 1e5, q = quaternion(0.5 * Math.sin(i / 7), 0.4 * Math.cos(i / 11), i / 23), amps = 12 + 8 * Math.sin(i / 31), b = turn([q[0], -q[1], -q[2], -q[3]], north)
    const d: Three = [1.05 * b[0] + 0.03 * b[1] + 15 + 0.6 * amps + 4 * Math.sin(i / 3), 0.96 * b[1] + 0.02 * b[2] - 22 - 0.4 * amps, 1.01 * b[2] + 9 + 5 * Math.cos(i / 5)]
    w.write('XKQ', at - 3e4, 0, ...q).write('BAT', at, 0, amps).write('MAG', at, 0, d[1], -d[0], d[2], 20, -35, 12, 0, 0, 0, 1).write('MAG', at, 1, ...d, -60, 5, 40, 0, 0, 0, 1)
  }
  return BinLog.from(w.toArray())
}
type Golden = [kind: MagFitted['kind'], motor: boolean, error?: number, yaw?: number, params?: number[]]
/** What ArduPilot's own MAGFit has for this flight: the mean error, the heading at the 101st reading, and offsets, scale, diagonals, off-diagonals and motor. */
const GOLDEN: { coverage: number; orientation: number; fits: Golden[] }[] = [
  { coverage: 0.275, orientation: 4, fits: [
    ['existing', false, 439.620278, 48.4779379],
    ['offsets', false, 32.2027616, 251.085513, [6.14321952, 26.6522582, 18.137947, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0]],
    ['scale', false, 30.1971206, 253.535876, [6.67023471, 29.0001076, 5.16228486, 1.03733607, 1, 1, 1, 0, 0, 0, 0, 0, 0]],
    ['iron', false, 10.4906906, 250.947041, [15.1333488, 37.3252865, 2.96310067, 1.04671607, 0.919793321, 1.08487955, 0.995327133, -0.0336033033, -0.0307621711, -0.00961563356, 0, 0, 0]],
    ['offsets', true, 30.6440153, 251.029626, [16.0988265, 11.3691801, 18.0390073, 1, 1, 1, 1, 0, 0, 0, -0.901753037, 1.38430154, 0.00896170412]],
    ['scale', true, 28.8646723, 253.308199, [16.4210062, 16.3462038, 6.25731152, 1.03461307, 1, 1, 1, 0, 0, 0, -0.917251275, 1.17031991, -0.0169006425]],
    ['iron', true, 9.09974517, 251.00292, [22.4620358, 31.6707061, 2.58757032, 1.04564056, 0.921038074, 1.08274297, 0.996218957, -0.0322154768, -0.0307069172, -0.00975214338, -0.652979432, 0.589977094, 0.0552310002]],
  ] },
  { coverage: 0.275, orientation: 0, fits: [
    ['existing', false, 33.4414389, 255.9951],
    ['offsets', false, 17.293928, 253.012554, [-79.4205713, 22.2467705, 27.9733542, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0]],
    ['scale', false, 17.2516196, 252.794226, [-79.4773437, 21.9938494, 29.3711516, 0.996137725, 1, 1, 1, 0, 0, 0, 0, 0, 0]],
    ['iron', false, 10.5306989, 250.918339, [-80.5023462, 24.4270565, 31.343661, 0.994791976, 0.959226679, 1.04487091, 0.995902411, -0.0141518155, -0.0014518656, 0.00023323319, 0, 0, 0]],
    ['offsets', true, 15.928513, 252.965226, [-71.0984805, 13.0542792, 27.426115, 1, 1, 1, 1, 0, 0, 0, -0.753793373, 0.832631994, 0.049567509]],
    ['scale', true, 15.8212397, 252.628182, [-71.1560856, 12.164398, 29.532657, 0.99405387, 1, 1, 1, 0, 0, 0, -0.75201074, 0.872671892, 0.0537689173]],
    ['iron', true, 9.13969337, 250.982774, [-72.9415425, 18.0818209, 30.7894736, 0.993825982, 0.960473194, 1.04281357, 0.996713232, -0.0126812707, -0.00138686566, 0.000159699837, -0.654326086, 0.591355657, 0.0555824275]],
  ] },
]
const log = flight(), near = (x: number, wanted: number, by: number, what: string) => expect(Math.abs(x - wanted), `${what}: ${x} for ${wanted}`).toBeLessThan(by)

describe('fitting compasses to a flight', () => {
  it('finds what the log has', () => {
    const s = magSetup(log)
    expect(s.compasses.map((c) => [c.compass, c.external, c.healthy, c.use])).toEqual([[1, true, true, true], [2, false, true, true]])
    expect([s.attitude, s.current]).toEqual(['EKF3', true])
    near(s.place![0], PLACE.lat, 1e-5, 'latitude')
    expect(s.range).toEqual([10_000, 49_900])
  })
  it('comes to the same as ArduPilot’s own', () => {
    const r = drain(magFit(log, { attitude: 'EKF3', ...PLACE, mounts: { 1: 'all', 2: 'all' } }))
    for (const [k, g] of GOLDEN.entries()) {
      const c = r.compasses[k]!, yaw = ((100 / 23) * 180) / Math.PI
      expect([c.coverage, c.orientation]).toEqual([g.coverage, g.orientation])
      expect(c.fits.map((f) => [f.kind, f.motor, f.calibration !== undefined])).toEqual(g.fits.map(([kind, motor, error]) => [kind, motor, error !== undefined]))
      for (const [i, [kind, motor, error, heading, params]] of g.fits.entries()) {
        const f = c.fits[i]!, what = `${k + 1} ${kind} ${motor}`
        if (error === undefined) continue
        near(f.error!, error, 1e-4, `${what} error`)
        // the attitude at a reading is a little after the 101st turn: it is logged 30 ms early
        near((((f.lines!.heading[100]! + yaw - heading!) % 360) + 540) % 360 - 180, 0, 1, `${what} heading`)
        if (params) calibrationParams(k + 1, f.calibration!).slice(0, 13).forEach(([name, v], j) => near(v, [...params.slice(0, 3), ...params.slice(4, 10), ...params.slice(10), params[3]!][j]!, 1e-4, `${what} ${name}`))
      }
    }
  })
  it('says a compass is mounted otherwise, and leaves it unless it is asked to put it right', () => {
    const c = drain(magFit(log, { attitude: 'EKF3', ...PLACE, mounts: {} })).compasses
    expect(c[0]!.mounted).toMatchObject({ best: 4, wrong: true })
    expect(c[0]!.orientation).toBe(2)
    expect(c[1]!.mounted).toBeUndefined()
  })
  it('has no fit for a flight without turns', () => {
    const c = drain(magFit(log, { attitude: 'EKF3', ...PLACE, from: 10_000, to: 11_500, mounts: {} })).compasses[1]!
    expect(c.coverage).toBeLessThan(0.1)
    expect(c.fits.find((f) => f.kind === 'iron' && f.motor)!.calibration).toBeUndefined()
  })
})
