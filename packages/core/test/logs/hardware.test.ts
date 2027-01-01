import { describe, expect, it } from 'vitest'
import type { HardwareSensor } from '../../src/api/services-logs.ts'
import { BinLog } from '../../src/logs/bin.ts'
import { drain } from '../../src/logs/format.ts'
import { hardwareReport, outputsOf, sensorsOf } from '../../src/logs/hardware.ts'
import { PARAM_GROUPS, sharedParams } from '../../src/logs/param-groups.ts'
import { logParams } from '../../src/logs/query.ts'
import { LogWriter } from './writer.ts'

const PARAMS: Record<string, number> = {
  INS_GYR_ID: 3081482, INS_ACC_ID: 3081482, INS_USE: 1, INS_GYROFFS_X: 0.01, INS_ACCOFFS_X: 0, INS_ACCSCAL_X: 1, INS_POS1_X: 0.1, INS_POS1_Y: 0, INS_POS1_Z: -0.02, INS_GYR2_ID: 2752778, INS_ACC2_ID: 2753034, INS_USE2: 0,
  COMPASS_PRIO1_ID: 97539, COMPASS_DEV_ID: 658945, COMPASS_DEV_ID2: 97539, COMPASS_USE2: 1, COMPASS_EXTERN2: 1, COMPASS_OFS2_X: 12, COMPASS_DIA2_X: 1, BARO1_DEVID: 750386, BARO_PRIMARY: 0,
  GPS1_TYPE: 9, GPS1_CAN_NODEID: 125, SERIAL1_PROTOCOL: 2, SERIAL1_BAUD: 57, CAN_P1_DRIVER: 1, CAN_P1_BITRATE: 1_000_000, CAN_D1_PROTOCOL: 1, CAN_D1_UC_ESC_BM: 0b110, CAN_D1_UC_ESC_OF: 1, CAN_D1_UC_SRV_BM: 1,
  SERVO1_FUNCTION: 4, SERVO2_FUNCTION: 33, SERVO3_FUNCTION: -1, ARMING_CHECK: 0, FRAME_CLASS: 1, FRAME_TYPE: 1, RC1_MIN: 1100, STAT_RUNTIME: 5,
}
function log(): BinLog {
  const w = new LogWriter()
  w.define(10, 'PARM', 'QNff', 'TimeUS,Name,Value,Default').define(11, 'VER', 'QBHBZIBH', 'TimeUS,BT,BST,Maj,FWS,GH,BU,APJ').define(12, 'MSG', 'QZ', 'TimeUS,Message').define(13, 'MAG', 'QBB', 'TimeUS,I,Health').define(14, 'CAND', 'QBBQQZBBI', 'TimeUS,Driver,NodeId,UID1,UID2,Name,Major,Minor,Version')
  w.define(15, 'PM', 'QIHIHIHI', 'TimeUS,MaxT,Load,Mem,IntE,ErrL,ErrC,LR').define(16, 'UART', 'QBff', 'TimeUS,I,Tx,Rx').define(17, 'CANS', 'QBII', 'TimeUS,I,T,R').define(18, 'WDOG', 'QbIHHHHHHBIBIIn', 'TimeUS,Tsk,IE,IEC,IEL,MvMsg,MvCmd,SmLn,FL,FT,FA,FP,ICSR,LR,TN')
  w.define(19, 'FILE', 'QNIBZ', 'TimeUS,FileName,Offset,Length,Data').define(20, 'GPS', 'QBBIH', 'TimeUS,I,Status,GMS,GWk')
  w.define(177, 'UNIT', 'QbZ', 'TimeUS,Id,Label').define(179, 'FMTU', 'QBNN', 'TimeUS,FmtType,UnitIds,MultIds')
  for (const [type, n] of [[13, 3], [16, 4], [17, 4], [20, 5]] as const) w.write('FMTU', 0, type, 's#'.padEnd(n, '-'), 'F'.padEnd(n, '-'))
  w.write('VER', 1, 0, 0, 4, 'ArduCopter V4.6.0 (1234abcd)', 0x1234abcd, 2, 9)
  for (const m of ['ArduCopter V4.6.0 (1234abcd)', 'ChibiOS: 88b84600', 'CubeBlack 0011', 'Param space used: 1/2', 'GPS 1: detected as u-blox at 230400 baud']) w.write('MSG', 1, m)
  for (const [name, value] of Object.entries(PARAMS)) w.write('PARM', 2, name, value, name === 'RC1_MIN' ? 1100 : 0)
  w.write('CAND', 3, 0, 125, 1, 2, 'org.ardupilot.gps', 1, 4, 0xabc).write('CAND', 4, 0, 125, 1, 2, 'org.ardupilot.gps', 1, 4, 0xabc)
  w.write('WDOG', 5, -2, 1 << 15, 1, 77, 0, 0, 0, 12, 3, 0x20, 180, 0x803, 0x8001, 'main').write('FILE', 6, '@SYS/uarts.txt', 0, 50, 'x').write('FILE', 6, '@SYS/uarts.txt', 50, 14, 'x').write('FILE', 6, 'crash_dump.bin', 0, 8, 'x')
  for (let i = 0; i < 20; i++) {
    const at = 1e6 * (i + 1)
    w.write('MAG', at, 0, i === 7 ? 0 : 1).write('PM', at, 4000, 350, 90_000, i > 5 ? (i > 10 ? 3 : 1) << 10 : 0, i > 5 ? 200 : 0, i > 5 ? i - 5 : 0, 400).write('UART', at, 1, 1000 + i, 2000).write('CANS', at, 0, 100 * i, 300 * i).write('GPS', at, 0, 3, 1000 * i * 1.0005 + 5000, 2300)
  }
  return BinLog.from(w.toArray())
}
const made = log(), r = drain(hardwareReport(made)), sensor = (kind: HardwareSensor['kind'], n: number) => r.sensors.find((s) => s.kind === kind && s.number === n)!, facts = (s: HardwareSensor) => Object.fromEntries(s.facts.map((f) => [f.fact, f.ok])), graph = (name: string) => r.graphs.find((g) => g.name === name)

describe('the hardware of a log', () => {
  it('names the vehicle and what ran on it', () => {
    expect(r).toMatchObject({ firmware: 'ArduCopter V4.6.0 (1234abcd)', hash: '1234abcd', system: 'ChibiOS: 88b84600', board: 'CubeBlack 0011, PX4_FMU_V2', boardId: 9, vehicle: { name: 'Copter', frame: [{ param: 'FRAME_CLASS', value: 1 }, { param: 'FRAME_TYPE', value: 1 }] } })
    expect([r.unchecked, r.crashed, r.plans]).toEqual([true, true, false])
  })
  it('lists its sensors', () => {
    expect(facts(sensor('imu', 1))).toEqual({ use: true, accelCalibrated: false, gyroCalibrated: true, accelWarm: false, gyroWarm: false })
    expect(sensor('imu', 1).position!.map((v) => Math.round(v * 100))).toEqual([10, 0, -2])
    expect(sensor('imu', 2).parts.map((p) => [p.label, p.id])).toEqual([['Gyro', 2752778], ['Accelerometer', 2753034]])
    // by priority, with the parameters of the place it is at
    expect(sensor('compass', 1)).toMatchObject({ parts: [{ param: 'COMPASS_DEV_ID2', id: 97539, node: 'org.ardupilot.gps' }] })
    expect(facts(sensor('compass', 1))).toEqual({ use: true, external: true, calibrated: true, ironCalibrated: false, motorCalibrated: false, healthy: false })
    expect(sensor('baro', 1).primary).toBe(true)
    expect(sensor('gps', 1)).toMatchObject({ type: { param: 'GPS1_TYPE', value: 9 }, device: 'u-blox', node: 'org.ardupilot.gps' })
    expect(r.nodes).toEqual([{ bus: 0, node: 125, name: 'org.ardupilot.gps', version: '1.4', hash: '00000abc', uid: '00000000000000010000000000000002' }])
  })
  it('has the fourth gyro by its own prefix', () => {
    expect(sensorsOf(new Map([['INS4_GYR_ID', 5], ['INS4_ACC_ID', 5], ['INS4_USE', 1]]))).toMatchObject([{ kind: 'imu', number: 4, parts: [{ param: 'INS4_GYR_ID', id: 5 }], facts: [{ fact: 'use', ok: true }, {}, {}, {}, {}] }])
  })
  it('tells which outputs go over CAN', () => {
    expect(r.outputs).toEqual([{ output: 1, function: 4, can: [{ driver: 1, as: 'servo', number: 1 }] }, { output: 2, function: 33, can: [{ driver: 1, as: 'esc', number: 0 }] }, { output: 3, function: -1, can: [] }])
    expect(outputsOf(new Map([['SERVO1_FUNCTION', 1], ['CAN_D1_PROTOCOL', 1], ['CAN_D1_UC_SRV_BM', 1]]))[0]!.can).toEqual([])
  })
  it('reads what went wrong', () => {
    expect(r.errors).toEqual([{ time: 7000, errors: ['Constraining NaN'], line: 200, count: 5 }, { time: 12_000, errors: ['Watchdog reset'], line: 200, count: 9 }])
    const [dog] = r.watchdogs, row = (name: string) => dog!.rows.find(([n]) => n === name)![1]
    expect([row('Scheduler task'), row('Internal errors'), row('Fault type'), row('Fault ICSR'), row('Fault thread')]).toEqual(['-2 (fast loop)', 'Main loop stuck', '3 (hard fault)', '0x803 (in hard fault)', 'main'])
    expect(dog!.line).toBe('WDOG, 0, -2, 32768, 1, 77, 0, 0, 0, 12, 3, 32, 180, 2051, 32769, main')
    expect(r.files).toEqual([{ name: '@SYS/uarts.txt', size: 64 }, { name: 'crash_dump.bin', size: 8 }])
  })
  it('draws how it fared', () => {
    expect(graph('Serial 1')).toMatchObject({ protocol: 2, baud: 57_600, limit: 5760 })
    expect(graph('CAN 1')).toMatchObject({ detail: '1 Mbit/s', limit: 6250 })
    expect([...graph('CAN 1')!.lines[2]!.y].map(Math.round)).toEqual(new Array(19).fill(400))
    expect(graph('Loop rate')!.lines.map((l) => [l.label, l.y[0]])).toEqual([['Slowest', 250], ['Average', 400]])
    // 0.05% fast for 19 s, in whole ms
    expect(graph('Clock against GPS')!.lines[0]!.y.at(-1)).toBe(9)
    expect(graph('Board voltage')).toBeUndefined()
  })
  it('leaves what is the vehicle’s own out of a file for another', () => {
    const names = (also: string[]) => sharedParams(logParams(made), new Set(also)).map((p) => p.name)
    expect(names([])).toContain('SERVO1_FUNCTION')
    for (const n of ['INS_GYR_ID', 'INS_GYROFFS_X', 'INS_ACC2_ID', 'INS_USE2', 'COMPASS_DEV_ID', 'COMPASS_OFS2_X', 'BARO1_DEVID', 'RC1_MIN', 'STAT_RUNTIME']) expect(names([]), n).not.toContain(n)
    expect(names(['RC Calibration'])).toContain('RC1_MIN')
    expect(new Set(PARAM_GROUPS.map((g) => g.id)).size).toBe(PARAM_GROUPS.length)
  })
})
