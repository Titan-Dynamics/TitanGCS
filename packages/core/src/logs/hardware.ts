/** What a log tells of the vehicle that wrote it: its parts, and how they fared. As ArduPilot's Hardware Report (github.com/ArduPilot/WebTools, HardwareReport/HardwareReport.js, GPL v3). */
import type { HardwareGraph, HardwareNode, HardwareOutput, HardwareReport, HardwareSensor, SensorFact, Three } from '../api/services-logs.ts'
import { BOARDS } from '../setup/boards.ts'
import { BUS, decodeDeviceId } from '../setup/device-id.ts'
import type { DataLog, LogRecord } from './format.ts'
import { compassNames } from './magfit.ts'
import { paramValues } from './query.ts'
import { decimate } from './series.ts'

type Params = ReadonlyMap<string, number>
const has = (log: DataLog, type: string, field?: string) => (log.counts.get(type) ?? 0) > 0 && (field === undefined || log.formats.get(type)!.fields.includes(field))
const fieldOf = (log: DataLog, type: string, ...names: string[]) => names.find((n) => has(log, type, n))
const xyz = (start: string) => ['X', 'Y', 'Z'].map((a) => start + a)
/** Whether any of them is something else than `usual`; one the vehicle hasn't got is not. */
const anySet = (p: Params, names: readonly string[], usual: number) => names.some((n) => p.has(n) && p.get(n) !== usual)
const position = (p: Params, start: string): Three | undefined => {
  const v = xyz(start).map((n) => p.get(n))
  return v.every((x) => x !== undefined) && v.some((x) => x !== 0) ? (v as Three) : undefined
}

// ---- its sensors ----

/** The instances of a type whose field was 1 all along, and those where it wasn't. */
function healthOf(log: DataLog | undefined, type: string, ...fields: string[]): Map<number, boolean> {
  const out = new Map<number, boolean>(), field = log && fieldOf(log, type, ...fields)
  if (field) for (const r of log.of(type)) {
    const n = Number(r.instance) || 0, ok = r.number(field) === 1
    if (!ok || !out.has(n)) out.set(n, ok)
  }
  return out
}
export function sensorsOf(p: Params, nodes: readonly HardwareNode[] = [], log?: DataLog): HardwareSensor[] {
  const out: HardwareSensor[] = [], on = (name: string) => (p.get(name) ?? 0) > 0
  const facts = (...all: [SensorFact, boolean | undefined][]) => all.flatMap(([fact, ok]) => (ok === undefined ? [] : [{ fact, ok }]))
  const nodeOf = (id: number) => { const d = decodeDeviceId(id); return d.type === BUS.dronecan ? (nodes.find((n) => n.node === d.address && n.bus === d.bus) ?? nodes.find((n) => n.node === d.address && n.bus === undefined))?.name : undefined }
  const part = (param: string, id: number, label?: 'Gyro' | 'Accelerometer') => { const node = nodeOf(id); return { param, id, ...(label && { label }), ...(node !== undefined && { node }) } }

  const accels = healthOf(log, 'IMU', 'AH'), gyros = healthOf(log, 'IMU', 'GH')
  for (let i = 1; i <= 5; i++) {
    // the fourth and fifth have a prefix of their own, and no number after it
    const pre = i > 3 ? `INS${i}` : 'INS', n = i > 3 ? '' : String(i), k = i === 1 ? '' : n, gyr = `${pre}_GYR${k}`, acc = `${pre}_ACC${k}`, gyro = p.get(`${gyr}_ID`) ?? 0, accel = p.get(`${acc}_ID`) ?? 0
    if (!gyro && !accel) continue
    const warm = (what: string) => on(`${pre}_TCAL${n}_ENABLE`) && anySet(p, [1, 2, 3].flatMap((d) => xyz(`${pre}_TCAL${n}_${what}${d}_`)), 0), at = position(p, `${pre}_POS${n}_`)
    out.push({
      kind: 'imu', number: i, parts: gyro === accel ? [part(`${gyr}_ID`, gyro)] : [...(gyro ? [part(`${gyr}_ID`, gyro, 'Gyro')] : []), ...(accel ? [part(`${acc}_ID`, accel, 'Accelerometer')] : [])],
      facts: facts(['use', on(`${pre}_USE${k}`)], ['accelCalibrated', anySet(p, xyz(`${acc}OFFS_`), 0) || anySet(p, xyz(`${acc}SCAL_`), 1)], ['gyroCalibrated', anySet(p, xyz(`${gyr}OFFS_`), 0)], ['accelWarm', warm('ACC')], ['gyroWarm', warm('GYR')], ['accelHealthy', accels.get(i - 1)], ['gyroHealthy', gyros.get(i - 1)]),
      ...(at && { position: at }),
    })
  }

  const compasses = healthOf(log, 'MAG', 'Health'), first: number[] = []
  for (let i = 1; i <= 3; i++) {
    const id = p.get(`COMPASS_PRIO${i}_ID`) ?? 0, own = id ? [1, 2, 3].find((n) => p.get(compassNames(n).id) === id) : undefined
    if (own === undefined) continue
    const c = compassNames(own)
    first[i - 1] = id
    out.push({ kind: 'compass', number: i, parts: [part(c.id, id)], facts: facts(['use', on(c.use)], ['external', on(c.external)], ['calibrated', anySet(p, c.offsets, 0)], ['ironCalibrated', anySet(p, c.diagonals, 1) || anySet(p, c.offDiagonals, 0)], ['motorCalibrated', anySet(p, c.motor, 0)], ['healthy', compasses.get(i - 1)]) })
  }
  for (let i = first.length + 1; i <= 8; i++) {
    const param = `COMPASS_DEV_ID${i === 1 ? '' : i}`, id = p.get(param)
    if (id && !first.includes(id)) out.push({ kind: 'compass', number: i, parts: [part(param, id)], facts: facts(['healthy', compasses.get(i - 1)]) })
  }

  const baros = healthOf(log, 'BARO', 'Health', 'H'), airspeeds = healthOf(log, 'ARSP', 'H')
  for (let i = 1; i <= 3; i++) {
    const id = p.get(`BARO${i}_DEVID`), wind = `BARO${i}_WCF_`
    if (id) out.push({ kind: 'baro', number: i, primary: p.get('BARO_PRIMARY') === i - 1, parts: [part(`BARO${i}_DEVID`, id)], facts: facts(['windCompensated', on(`${wind}ENABLE`) && anySet(p, ['FWD', 'BCK', 'RGT', 'LFT', 'UP', 'DN'].map((d) => wind + d), 0)], ['healthy', baros.get(i - 1)]) })
  }
  for (let i = 1; i <= 6; i++) {
    const pre = `ARSPD${i === 1 ? '' : i}_`, id = p.get(`${pre}DEVID`)
    if (id) out.push({ kind: 'airspeed', number: i, primary: (p.get('ARSPD_PRIMARY') ?? 0) === i - 1, parts: [part(`${pre}DEVID`, id)], facts: facts(['use', on(`${pre}USE`)], ['healthy', airspeeds.get(i - 1)]) })
  }

  const found = new Map<number, string>()
  if (log && has(log, 'MSG')) for (const r of log.of('MSG')) {
    const m = /^GPS (\d+).*\bas (\S+)/.exec(r.text('Message') ?? '')
    if (m) found.set(Number(m[1]), m[2]!)
  }
  for (let i = 1; i <= 2; i++) {
    const old = `GPS_TYPE${i === 1 ? '' : i}`, now = `GPS${i}_TYPE`, name = p.has(old) ? old : now, type = p.get(name), at = position(p, name === old ? `GPS_POS${i}_` : `GPS${i}_POS_`)
    if (!type) continue
    const pair = name === old ? `GPS_MB${i}_` : `GPS${i}_MB_`, apart = p.get(`${pair}TYPE`) === 1 ? position(p, `${pair}OFS_`) : undefined, node = DRONECAN_GPS.has(type) ? p.get(name === old ? `GPS_CAN_NODEID${i}` : `GPS${i}_CAN_NODEID`) : undefined
    // one on each bus can have the same number
    const named = nodes.filter((n) => n.node === node), device = found.get(i), base = at ?? [0, 0, 0]
    out.push({ kind: 'gps', number: i, parts: [], facts: [], type: { param: name, value: type }, ...(device !== undefined && { device }), ...(new Set(named.map((n) => n.name)).size === 1 && { node: named[0]!.name }), ...(at && { position: at }), ...(apart && { second: [base[0] - apart[0], base[1] - apart[1], base[2] - apart[2]] }) })
  }
  const placed = (kind: 'rangefinder' | 'flow' | 'visual', number: number, pre: string) => {
    const value = p.get(`${pre}TYPE`), at = position(p, `${pre}POS_`)
    if (value) out.push({ kind, number, parts: [], facts: [], type: { param: `${pre}TYPE`, value }, ...(at && { position: at }) })
  }
  for (let i = 1; i <= 10; i++) placed('rangefinder', i, `RNGFND${i === 10 ? 'A' : i}_`)
  placed('flow', 1, 'FLOW_')
  placed('visual', 1, 'VISO_')
  return out
}
const DRONECAN_GPS = new Set([9, 22, 23])

// ---- its outputs ----

export function outputsOf(p: Params): HardwareOutput[] {
  const drivers = [1, 2, 3].filter((d) => [1, 2, 3].some((port) => p.get(`CAN_P${port}_DRIVER`) === d) && p.get(`CAN_D${d}_PROTOCOL`) === 1).map((driver) => {
    const of = (end: string) => p.get(`CAN_D${driver}_UC_${end}`) ?? 0
    return { driver, esc: of('ESC_BM'), offset: of('ESC_OF'), servo: of('SRV_BM'), himark: (of('OPTION') & 64) !== 0 }
  })
  const out: HardwareOutput[] = []
  for (let i = 1; i <= ((p.get('SERVO_32_ENABLE') ?? 0) > 0 ? 32 : 16); i++) {
    const value = p.get(`SERVO${i}_FUNCTION`), bit = 1 << (i - 1)
    if (value === undefined) continue
    // one that is a GPIO never goes over CAN, nor do more than 20 ESCs or 17 of Himark's servos
    const can = value < 0 ? [] : drivers.flatMap((d): HardwareOutput['can'] => {
      const esc = i - 1 - d.offset
      return [...(d.esc & bit && esc >= 0 && esc < 20 ? [{ driver: d.driver, as: 'esc' as const, number: esc }] : []), ...(d.servo & bit ? (d.himark ? (i <= 17 ? [{ driver: d.driver, as: 'himark' as const, number: i - 1 }] : []) : [{ driver: d.driver, as: 'servo' as const, number: i }]) : [])]
    })
    out.push({ output: i, function: value, can })
  }
  return out
}

// ---- what wrote the log ----

const BUILDS: Readonly<Record<string, number>> = { ArduRover: 1, ArduCopter: 2, ArduPlane: 3, AntennaTracker: 4, ArduSub: 7, Blimp: 12 }
const VEHICLES: Readonly<Record<number, string>> = { 1: 'Rover', 2: 'Copter', 3: 'Plane', 4: 'Antenna Tracker', 7: 'Sub', 12: 'Blimp', 13: 'Helicopter' }
type Identity = Pick<HardwareReport, 'firmware' | 'system' | 'hash' | 'board' | 'boardId' | 'vehicle'>
function identityOf(log: DataLog, p: Params): Identity {
  const out: { -readonly [K in keyof Identity]: Identity[K] } = {}
  let build: number | undefined
  if (has(log, 'VER')) {
    const r = log.of('VER').next().value as LogRecord, name = Object.keys(BUILDS).find((n) => BUILDS[n] === r.number('BU'))
    out.firmware = r.text('FWS') ?? ''
    // one a maker gave a name of its own
    if (name && out.firmware && !out.firmware.startsWith(name)) out.firmware += ` [${name} V${r.number('Maj')}.${r.number('Min')}.${r.number('Pat')}]`
    if (r.has('GH')) out.hash = r.number('GH').toString(16).padStart(8, '0')
    if (r.number('APJ') > 0) out.boardId = r.number('APJ')
    if (r.has('BU')) build = r.number('BU')
  }
  const messages = has(log, 'MSG') ? [...log.of('MSG')].map((r) => (r.text('Message') ?? '').trim()) : []
  // the firmware, its system and the board come one after the other as a log starts, and then how full its parameters are
  const at = messages.findIndex((m, i) => /^(ArduRover|ArduCopter|ArduPlane|AntennaTracker|ArduSub|Blimp) .+\(.+\)/.test(m) && messages[i + 3]?.startsWith('Param space used:')), m = /^(\w+) .+\((.+)\)/.exec(messages[at] ?? '')
  if (m) {
    out.firmware ||= m[0]
    out.hash ??= m[2]!
    build ??= BUILDS[m[1]!]
    out.system = messages[at + 1]!
    out.board = messages[at + 2]!
  }
  if (out.boardId !== undefined && BOARDS[out.boardId]) out.board = [out.board, BOARDS[out.boardId]].filter(Boolean).join(', ')
  const name = build === undefined ? undefined : VEHICLES[build]
  if (!name) return out
  const quad = build === 3 && (p.get('Q_ENABLE') ?? 0) > 0, heli = [6, 11].includes(p.get('FRAME_CLASS') ?? 0)
  const frame = quad ? ['Q_FRAME_CLASS', 'Q_FRAME_TYPE'] : build === 7 ? ['FRAME_CONFIG'] : build === 2 || build === 13 ? (heli ? ['FRAME_CLASS'] : ['FRAME_CLASS', 'FRAME_TYPE']) : build === 1 ? ['FRAME_CLASS', 'FRAME_TYPE'] : []
  out.vehicle = { name: !quad ? name : (p.get('Q_TAILSIT_ENABLE') ?? 0) > 0 ? 'Tailsitter' : (p.get('Q_TILT_ENABLE') ?? 0) > 0 ? 'Tilt-rotor QuadPlane' : 'QuadPlane', frame: frame.flatMap((param) => (p.has(param) ? [{ param, value: p.get(param)! }] : [])) }
  return out
}
function nodesOf(log: DataLog): HardwareNode[] {
  const out = new Map<string, HardwareNode>()
  if (has(log, 'CAND')) for (const r of log.of('CAND')) {
    const uid = (n: number) => (Number.isNaN(n) ? '' : n.toString(16).toUpperCase().padStart(16, '0')), node = Number(log.hasInstances('CAND') ? r.instance : r.number('NodeId'))
    const one: HardwareNode = { ...(r.has('Driver') && { bus: r.number('Driver') }), node, name: r.text('Name') ?? '', version: `${r.number('Major')}.${r.number('Minor')}`, hash: (r.number('Version') || 0).toString(16).padStart(8, '0'), uid: uid(r.number('UID1')) + uid(r.number('UID2')) }
    out.set(JSON.stringify(one), one)
  }
  return [...out.values()].sort((a, b) => (a.bus ?? 0) - (b.bus ?? 0) || a.node - b.node)
}

// ---- what went wrong ----

/** The bits of ArduPilot's internal errors: AP_InternalError.h. */
const ERRORS = [
  'Logger mapping failure', 'Logger missing structure', 'Logger writing without format', 'Logger too many deletions', 'Logger bad file name', 'Panic', 'Logger flushing without semaphore', 'Logger bad current block', 'Logger bad block count', 'Logger dequeue failure',
  'Constraining NaN', 'Watchdog reset', 'IOMCU reset', 'IOMCU failure', 'SPI failure', 'Main loop stuck', 'GCS bad mission protocol link', 'Bitmask range', 'GCS offset', 'I2C interrupt', 'Flow of control', 'Switch full sector recursion', 'Bad rotation', 'Stack overflow',
  'IMU reset', 'GPIO interrupt', 'Memory guard', 'DMA failure', 'Parameters restored', 'Invalid arguments to function',
]
const bitsOf = (mask: number) => Array.from({ length: 32 }, (_, i) => i).filter((i) => (mask >>> i) & 1)
function errorsOf(log: DataLog): HardwareReport['errors'] {
  const all: { time: number; mask: number; line: number; count: number }[] = []
  const mask = fieldOf(log, 'PM', 'IntE', 'InE'), count = fieldOf(log, 'PM', 'ErrC', 'ErC')
  if (mask && count && has(log, 'PM', 'ErrL')) for (const r of log.of('PM')) all.push({ time: r.timeMs, mask: r.number(mask), line: r.number('ErrL'), count: r.number(count) })
  if (has(log, 'MON', 'IErr')) for (const r of log.of('MON')) all.push({ time: r.timeMs, mask: r.number('IErr'), line: r.number('IErrLn'), count: r.number('IErrCnt') })
  const out: HardwareReport['errors'] = []
  let last = { mask: 0, line: 0, count: 0 }
  for (const e of all.sort((a, b) => a.time - b.time)) {
    if (e.mask !== last.mask || e.line !== last.line) {
      const fresh = bitsOf(e.mask & ~last.mask)
      if (e.mask !== 0) out.push({ time: e.time, errors: fresh.map((b) => ERRORS[b] ?? `Error ${b}`), line: e.line, count: e.count - last.count })
      last = { ...e }
    } else if (e.count > last.count) {
      if (out.length) out.at(-1)!.count += e.count - last.count
      last.count = e.count
    }
  }
  return out
}
const TASKS: Readonly<Record<string, string>> = { '-3': 'waiting for a sample', '-2': 'fast loop', '-1': 'before the loop' }
const FAULTS: Readonly<Record<string, string>> = { 1: 'reset', 2: 'NMI', 3: 'hard fault', 4: 'memory management', 5: 'bus fault', 6: 'usage fault' }
const EXCEPTIONS: Readonly<Record<string, string>> = { 0: 'thread mode', 2: 'NMI', 3: 'hard fault', 4: 'memory management fault', 5: 'bus fault', 6: 'usage fault', 11: 'SVCall', 12: 'debug', 14: 'PendSV', 15: 'SysTick' }
/** The processor's Interrupt Control and State Register: which exception it was in, and which one waited. ST PM0253. */
function interrupts(icsr: number): string {
  const of = (n: number) => (n >= 16 ? `IRQ ${n - 16}` : EXCEPTIONS[n] ?? 'reserved'), waiting = (icsr >>> 12) & 0x7f
  return [`in ${of(icsr & 0x1ff)}`, ...(waiting ? [`${of(waiting)} waiting`] : [])].join(', ')
}
function watchdogsOf(log: DataLog): HardwareReport['watchdogs'] {
  const out = new Map<string, HardwareReport['watchdogs'][number]>()
  if (has(log, 'WDOG')) for (const r of log.of('WDOG')) {
    const n = (f: string) => r.number(f), hex = (f: string) => `0x${(n(f) >>> 0).toString(16)}`, noted = (f: string, names: Readonly<Record<string, string>>) => `${n(f)}${names[n(f)] ? ` (${names[n(f)]})` : ''}`
    const rows: [string, string][] = [
      ['Scheduler task', noted('Tsk', TASKS)], ['Internal errors', bitsOf(n('IE')).map((b) => ERRORS[b] ?? `Error ${b}`).join(', ') || 'None'], ['Internal error count', String(n('IEC'))], ['Internal error line', String(n('IEL'))], ['Last MAVLink message', noted('MvMsg', { 0: 'none' })],
      ['Last MAVLink command', noted('MvCmd', { 0: 'none' })], ['Semaphore line', noted('SmLn', { 0: 'not waiting' })], ['Fault line', String(n('FL'))], ['Fault type', noted('FT', FAULTS)], ['Fault address', hex('FA')], ['Fault thread priority', String(n('FP'))],
      ['Fault ICSR', `${hex('ICSR')} (${interrupts(n('ICSR') >>> 0)})`], ['Fault return address', hex('LR')], ['Fault thread', r.text('TN') ?? ''],
    ]
    // for ArduPilot's Tools/scripts/decode_watchdog.py
    out.set(JSON.stringify(rows), { rows, line: ['WDOG', 0, ...['Tsk', 'IE', 'IEC', 'IEL', 'MvMsg', 'MvCmd', 'SmLn', 'FL', 'FT', 'FA', 'FP', 'ICSR', 'LR'].map(n), r.text('TN') ?? ''].join(', ') })
  }
  return [...out.values()]
}
function coprocessorOf(log: DataLog): HardwareReport['coprocessor'] {
  if (!has(log, 'IOMC')) return undefined
  const most = new Map<string, number>(), fields = ['RSErr', 'Nerr', 'Nerr2', 'NDel'].filter((f) => has(log, 'IOMC', f))
  for (const r of log.of('IOMC')) for (const f of fields) most.set(f, Math.max(most.get(f) ?? 0, r.number(f)))
  const names: Record<string, 'status' | 'autopilot' | 'iomcu' | 'delayed'> = { RSErr: 'status', Nerr: 'autopilot', Nerr2: 'iomcu', NDel: 'delayed' }
  return fields.map((f) => ({ what: names[f]!, count: most.get(f) ?? 0 }))
}

// ---- its graphs ----

const COLUMNS = 400
type Values = { x: number[]; y: number[] }
/** SERIALn_BAUD as a number of bits a second. */
function baudOf(rate: number | undefined): number | undefined {
  if (rate === undefined) return undefined
  const r = rate <= 0 ? 57 : rate
  return { 1: 1200, 2: 2400, 4: 4800, 9: 9600, 19: 19_200, 38: 38_400, 57: 57_600, 111: 111_100, 115: 115_200, 230: 230_400, 460: 460_800, 921: 921_600 }[r] ?? (r > 2000 ? r : r * 1000)
}
type Port = Pick<HardwareGraph, 'name' | 'protocol' | 'detail'> & { baud?: number | undefined }
function portOf(p: Params, n: number): Port {
  const serial = p.get(`SERIAL${n}_PROTOCOL`)
  if (serial !== undefined) return { name: `Serial ${n}`, protocol: serial, baud: serial === 50 ? 1_500_000 : baudOf(p.get(`SERIAL${n}_BAUD`)) }
  const net = `NET_P${n - 20}_`, address = [0, 1, 2, 3].map((i) => p.get(`${net}IP${i}`))
  if (n > 20 && p.has(`${net}PROTOCOL`)) return { name: `Network ${n - 20}`, protocol: p.get(`${net}PROTOCOL`), detail: [{ 1: 'UDP client', 2: 'UDP server', 3: 'TCP client', 4: 'TCP server' }[p.get(`${net}TYPE`) ?? 0], address.every((a) => a !== undefined) ? `${address.join('.')}:${p.get(`${net}PORT`) ?? ''}` : undefined].filter(Boolean).join(' ') }
  for (const [driver, offset] of [[1, 40], [2, 50]] as const) {
    const can = `CAN_D${driver}_UC_S${n - offset}_`
    if (n > offset && p.has(`${can}PRO`)) return { name: `CAN ${driver} serial ${n - offset}`, protocol: p.get(`${can}PRO`), detail: p.has(`${can}NOD`) ? `Node ${p.get(`${can}NOD`)}` : undefined, baud: baudOf(p.get(`${can}BD`)) }
  }
  return n === 100 ? { name: 'IOMCU', baud: 1_500_000 } : { name: `UART ${n}` }
}
function* graphsOf(log: DataLog, p: Params): Generator<number, HardwareGraph[]> {
  const out: HardwareGraph[] = []
  const line = (label: string, { x, y }: Values) => { const at = { x: Float64Array.from(x), y: Float64Array.from(y) }; return { label, ...decimate(at, at.x[0] ?? 0, at.x.at(-1) ?? 0, COLUMNS) } }
  /** One line for each of `fields`, and for each instance; one that has no number in it is left out. */
  const read = (type: string, fields: readonly (readonly [label: string, of: string | ((r: LogRecord) => number)])[], named?: (r: LogRecord) => string): HardwareGraph['lines'] => {
    const all = new Map<string, Values>()
    if (has(log, type.replace(/\[.*/, ''))) for (const r of log.of(type)) for (const [label, of] of fields) {
      const y = typeof of === 'string' ? r.number(of) : of(r)
      if (!Number.isFinite(y)) continue
      const key = named ? named(r) + label : label, v = all.get(key) ?? { x: [], y: [] }
      if (!v.x.length) all.set(key, v)
      v.x.push(r.timeMs)
      v.y.push(y)
    }
    return [...all].map(([label, v]) => line(label, v))
  }
  const add = (g: HardwareGraph) => { if (g.lines.some((l) => l.x.length > 1)) out.push(g) }
  const chip = has(log, 'MCU') ? 'MCU' : 'POWR'
  add({ name: 'Temperature', unit: '°C', lines: [...read('HEAT', [['Heater target', 'Targ'], ['Heater', 'Temp']]), ...read(chip, [['Processor', 'MTemp']]), ...read('IMU', [['', 'T']], (r) => `IMU ${(Number(r.instance) || 0) + 1}`)] })
  yield 0.2
  add({ name: 'Board voltage', unit: 'V', lines: [...read('POWR', [['Servo rail', 'VServo'], ['5 V rail', 'Vcc']]), ...read(chip, [['Processor', 'MVolt'], ['Least', 'MVmin'], ['Most', 'MVmax']])] })
  const flags = fieldOf(log, 'POWR', 'Flags', 'Flg'), ever = fieldOf(log, 'POWR', 'AccFlags', 'AccFlg')
  // nothing to see where they never changed
  if (flags && !(ever && [...log.of('POWR')].every((r) => (r.number(ever) & 32) === 0))) {
    add({ name: 'Power', unit: '', steps: true, lines: read('POWR', ['Brick valid', 'Servo rail valid', 'USB connected', 'Peripheral overcurrent', 'High-power peripheral overcurrent'].map((label, i) => [label, (r) => (r.number(flags) >> i) & 1] as const)) })
  }
  yield 0.35
  add({ name: 'Processor load', unit: '%', lines: read('PM', [['Load', (r) => r.number('Load') / 10]]) })
  add({ name: 'Free memory', unit: 'bytes', lines: read('PM', [['Free', 'Mem']]) })
  add({ name: 'Loop rate', unit: 'Hz', lines: read('PM', [['Slowest', (r) => 1e6 / r.number('MaxT')], ['Average', 'LR']]) })
  yield 0.5
  if (has(log, 'UART')) for (const n of (log.instances.get('UART') ?? []).map(Number).sort((a, b) => a - b)) {
    const { baud, ...port } = portOf(p, n)
    // 10 bits for each byte
    add({ ...port, unit: 'bytes/s', lines: read(`UART[${n}]`, [['Received', 'Rx'], ['Sent', 'Tx']]), ...(baud !== undefined && { baud, limit: baud / 10 }) })
  }
  if (has(log, 'CANS')) for (const n of (log.instances.get('CANS') ?? []).map(Number).sort((a, b) => a - b)) {
    const port = [1, 2, 3, 4, 5, 6, 7, 8, 9].find((i) => p.get(`CAN_P${i}_DRIVER`) === n + 1), fast = ((p.get(`CAN_D${n + 1}_UC_OPTION`) ?? 0) & 4) !== 0, rate = port === undefined ? undefined : fast ? (p.get(`CAN_P${port}_FDBITRATE`) ?? NaN) * 1e6 : p.get(`CAN_P${port}_BITRATE`)
    let was: { time: number; sent: number; got: number } | undefined
    const v: Record<'got' | 'sent' | 'all', Values> = { got: { x: [], y: [] }, sent: { x: [], y: [] }, all: { x: [], y: [] } }
    for (const r of log.of(`CANS[${n}]`)) {
      const now = { time: r.timeMs, sent: r.number('T'), got: r.number('R') }, s = was ? (now.time - was.time) / 1000 : 0
      if (was && s > 0) for (const [k, y] of [['got', now.got - was.got], ['sent', now.sent - was.sent], ['all', now.got - was.got + now.sent - was.sent]] as const) {
        v[k].x.push(now.time)
        v[k].y.push(y / s)
      }
      was = now
    }
    // the longest frame with the most bits stuffed, and the gap after it: 157 and 3 bits
    add({ name: `CAN ${n + 1}`, unit: 'frames/s', lines: [line('Received', v.got), line('Sent', v.sent), line('Both', v.all)], ...(rate ? { detail: `${rate / 1e6} Mbit/s`, ...(!fast && { limit: Math.floor(rate / 160), rough: true }) } : {}) })
  }
  yield 0.7
  if (has(log, 'STAK')) {
    const names = new Map<string, { name: string; priority: number }>()
    for (const r of log.of('STAK')) if (!names.has(r.instance ?? '')) names.set(r.instance ?? '', { name: r.text('Name') ?? '', priority: r.number('Pri') })
    const label = (r: LogRecord) => names.get(r.instance ?? '')!.name, first = new Map([...names.values()].map((n) => [n.name, n.priority])), sorted = (l: HardwareGraph['lines']) => l.sort((a, b) => (first.get(b.label) ?? 0) - (first.get(a.label) ?? 0))
    add({ name: 'Free stack', unit: 'bytes', lines: sorted(read('STAK', [['', 'Free']], label)) })
    add({ name: 'Used stack', unit: '%', lines: sorted(read('STAK', [['', (r) => (100 * (r.number('Total') - r.number('Free'))) / r.number('Total')]], label)) })
  }
  add({ name: 'Log messages dropped', unit: '', lines: read('DSF', [['Dropped', 'Dp']]) })
  add({ name: 'Log buffer free', unit: 'bytes', lines: read('DSF', [['Most', 'FMx'], ['Average', 'FAv'], ['Least', 'FMn']]) })
  yield 0.85
  // how the vehicle's clock and the satellites' drift apart; the third GPS is the first two blended
  const drift = new Map<string, Values & { gps: number; clock: number }>()
  if (has(log, 'GPS', 'GWk')) for (const r of log.of('GPS')) {
    const week = r.number('GWk'), ms = r.number('GMS'), key = r.instance ?? '0', gps = week * 604_800_000 + ms
    if (key === '2' || r.number('Status') < 3 || !(week > 1000) || !(ms > 0)) continue
    const d = drift.get(key) ?? { x: [], y: [], gps, clock: r.timeMs }
    drift.set(key, d)
    d.x.push(r.timeMs)
    d.y.push(gps - d.gps - (r.timeMs - d.clock))
  }
  // 1000 parts in a million, so that what is usual doesn't look bad
  const long = Math.max(0, ...[...drift.values()].map((d) => d.x.at(-1)! - d.x[0]!)) / 1000
  add({ name: 'Clock against GPS', unit: 'ms', lines: [...drift].map(([k, d]) => line(`GPS ${Number(k) + 1}`, d)), least: long })
  return out
}

/** The files in a log's FILE messages, such as scripts and @SYS/uarts.txt, by name with their size. */
function filesOf(log: DataLog): HardwareReport['files'] {
  const all = new Map<string, number>()
  if (has(log, 'FILE', 'FileName')) for (const r of log.of('FILE')) {
    const name = r.text('FileName') ?? '', end = r.number('Offset') + (r.number('Length') || 0)
    if (name) all.set(name, r.number('Offset') === 0 ? end : Math.max(all.get(name) ?? 0, end))
  }
  return [...all].map(([name, size]) => ({ name, size }))
}
export function* hardwareReport(log: DataLog): Generator<number, HardwareReport> {
  const p = paramValues(log), nodes = nodesOf(log), watchdogs = watchdogsOf(log), files = filesOf(log), coprocessor = coprocessorOf(log)
  yield 0.2
  const errors = errorsOf(log), sensors = sensorsOf(p, nodes, log), graphs = yield* (function* () {
    const steps = graphsOf(log, p)
    let s = steps.next()
    for (; !s.done; s = steps.next()) yield 0.3 + 0.7 * s.value
    return s.value
  })()
  return {
    ...identityOf(log, p), nodes, sensors, outputs: outputsOf(p), watchdogs, errors, files, graphs, ...(coprocessor && { coprocessor }),
    unchecked: (p.get('ARMING_SKIPCHK') ?? 0) !== 0 || p.get('ARMING_CHECK') === 0, crashed: files.some((f) => f.name.endsWith('crash_dump.bin')), plans: ['CMD', 'FNCE', 'RALY'].some((t) => has(log, t)),
    sizes: [...log.counts].map(([type, count]) => ({ type, count, bytes: count * (log.formats.get(type)?.length ?? 0) })).sort((a, b) => b.bytes - a.bytes),
  }
}
