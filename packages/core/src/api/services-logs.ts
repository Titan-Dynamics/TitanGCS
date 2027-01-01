/**
 * Logs: opening one of any kind (.bin, .log, .tlog, .ulg) and asking it for what a screen shows. The services keep the open
 * logs; the interface has an id. Times are ms since the vehicle started (a telemetry log: since its first packet); `bootTime`
 * makes them dates.
 */
import { z } from 'zod'
import type { MessageDoc } from '../logs/docs.ts'
import type { LogCommand, LogEvent, LogMode, LogParam, LogRow, LogTrack, LogTypeInfo, TrackPoint } from '../logs/query.ts'
import type { SeriesStats } from '../logs/series.ts'
import type { LogSummary } from '../logs/summary.ts'
import { method } from '../rpc/index.ts'
import type { Progress } from './link.ts'

export interface OpenLogInfo {
  id: string
  path: string
  name: string
  kind: 'bin' | 'log' | 'ulog' | 'tlog'
  /** bytes, and those that were no message */
  size: number
  skipped: number
  /** messages */
  count: number
  /** ms since 1970 when the vehicle started; null when the log never had a GPS fix */
  bootTime: number | null
  start: number
  end: number
  /** "ArduCopter V4.6.0 (1234abcd)" */
  version: string
  vehicle: string
  frame: string
  /** as VehicleInfo has it; null when it doesn't say */
  firmware: string | null
  types: LogTypeInfo[]
}
/** What a line of a graph is: a field of a type ("IMU", "IMU[1]"), or an expression ("sqrt(MAG.MagX**2)"). */
const item = z.union([
  z.object({ type: z.string().min(1), field: z.string().min(1), /** "x2", "/1000 +5", "&12" */ modifier: z.string().optional() }),
  z.object({ expression: z.string().min(1).max(4000) }),
])
export type LogSeriesItem = z.infer<typeof item>
export interface LogSeries {
  x: Float64Array
  y: Float64Array
  unit: string
  /** of all the points from `from` to `to`, not only those sent */
  stats: SeriesStats
  /** why it can't be drawn; the arrays are empty */
  error?: string
}
export interface LogGraphPreset { name: string; description: string; /** what this log has of it; empty when nothing */ items: { text: string; type?: string; field?: string; expression?: string; right: boolean }[] }

/** One log of the Log Index. A damaged one (TP: "Can't be read") has the file's own facts only. */
export type LogIndexEntry = { path: string; name: string; /** from the log folder */ folder: string; size: number; modified: number } &
  ({ damaged: true } | ({ damaged: false } & LogSummary))
/** `logs`: those just read, so that a list can fill as they come */
export interface LogIndexProgress extends Progress { logs: LogIndexEntry[] }

/** A sensor the log has enough of for a spectrum: batches of fast samples (ISBH/ISBD), ACC and GYR messages, or IMU. */
export interface FftSource { id: string; /** "GYR1 batches" */ name: string; kind: 'batch' | 'raw' | 'imu'; sensor: 'ACC' | 'GYR'; instance: number; /** Hz */ rate: number; samples: number }
export interface FftResult {
  /** Hz */
  freq: Float64Array
  /** magnitude in the sensor's unit, and 20*log10 of it */
  axes: { name: string; magnitude: Float64Array; db: Float64Array }[]
  rate: number
  /** samples in each part, and how many parts were averaged. Smaller than asked for when the batches are. */
  size: number
  windows: number
}
export interface SpectrogramResult {
  /** ms, of each column */
  times: Float64Array
  freq: Float64Array
  /** dB: column after column, each of freq.length values */
  db: Float32Array
  rate: number
}
/** What a rate controller logs: the target, the actual rate, the error, its parts, and all of them together. */
export const PID_KEYS = ['Tar', 'Act', 'Err', 'P', 'I', 'D', 'FF', 'DFF', 'Out'] as const
export type PidKey = (typeof PID_KEYS)[number]
/** The values the controller's parameters had from `from` to `to`, in ms, by their names without the prefix. `longest`: the most samples in a row. */
export interface PidSet { from: number; to: number; values: Record<string, number>; longest?: number }
/** A controller a log has: `type` is the message it is in. Times in ms. */
export interface PidAxis { id: string; type: string; name: string; unit: string; /** the log has its target and rate in radians */ radians?: boolean; prefix: string; from: number; to: number; keys: PidKey[]; sets: PidSet[] }
/** What the answer to a step says: times in s, overshoot in percent. One that doesn't settle near 1 has its end alone. */
export interface StepStats { final: number; rise?: number; peak?: number; peakTime?: number; overshoot?: number; settling?: number }
export interface PidSetResult {
  windows: number
  /** the mean amplitude at each frequency, and the power for each Hz */
  amplitude: Partial<Record<PidKey, Float64Array>>
  power: Partial<Record<PidKey, Float64Array>>
  /** the answer to a step, a sample each 1/rate: the mean, and some of the `count` it is of */
  step?: { mean: Float64Array; each: Float64Array[]; count: number; stats?: StepStats }
}
/** By the controller's sets of values; null for one without enough samples in a row. */
export interface PidResult { freq: Float64Array; rate: number; size: number; sets: (PidSetResult | null)[] }
/** The gyros of a log with fast samples: `after` is after their filters. `ids` are their device IDs, `flight` from the first throttle to the last, in ms. */
export interface GyroInfo {
  sources: { id: string; kind: 'batch' | 'raw'; sensor: number; after: boolean; /** Hz */ rate: number }[]
  /** of the firmware's filters (VER.FV) */
  version: number
  ids: number[]
  primary: number
  flight?: [from: number, to: number]
}
const notchSettings = z.object({
  enable: z.number(), mode: z.number(), freq: z.number(), bandwidth: z.number(), attenuation: z.number(), ref: z.number(), minRatio: z.number(), harmonics: z.number(), options: z.number(), escMask: z.number(),
})
const filterSettings = z.object({ /** INS_GYRO_FILTER */ lowPass: z.number(), version: z.number().int(), notches: z.array(notchSettings).max(4) })
export type FilterSettings = z.infer<typeof filterSettings>
/** By the gyro's axes: the mean amplitude at each frequency, and the power for each Hz. */
export interface GyroSpectrum { amplitude: Float64Array[]; power: Float64Array[] }
interface Band { mean: Float64Array; least: Float64Array; most: Float64Array }
/** Where a notch was: the first harmonic over time (ms, Hz) for each thing it followed, and where each harmonic was in what is looked at. */
export interface NotchReview {
  /** the log hasn't got what it follows */
  missing?: boolean
  lines: { x: Float64Array; y: Float64Array }[]
  harmonics: { harmonic: number; /** it is never under this */ least: number; mean: number; from: number; to: number }[]
}
export interface FilterReview {
  rate: number
  size: number
  freq: Float64Array
  /** as logged before and after the vehicle's filters, and what those asked for would make of it */
  before?: GyroSpectrum
  after?: GyroSpectrum
  estimate?: GyroSpectrum
  /** what the filters let through, and how late in degrees */
  bode: { freq: Float64Array; gain: Band; phase: Band }
  /** null for one that is off */
  notches: (NotchReview | null)[]
  /** where the vehicle logged them */
  logged: { x: Float64Array; y: Float64Array }[][]
  /** there are no samples in what is looked at */
  empty?: boolean
  /** how much of the time there are enough samples for, 0 to 1 */
  usable?: number
  mean: { throttle?: number; rpm1?: number; rpm2?: number; escRpm?: number; motors?: number }
}
export type Three = [x: number, y: number, z: number]
/** A compass's calibration as its parameters have it. `motor` is for each ampere. */
export interface MagCalibration { offsets: Three; diagonals: Three; offDiagonals: Three; scale: number; motor: Three; orientation: number }
/** The compasses of a log, from 1, and what they can be fitted with. */
export interface MagSetup {
  compasses: { compass: number; id: number; use: boolean; external: boolean; healthy: boolean; existing: MagCalibration }[]
  attitudes: { id: string; label: string }[]
  /** the one the vehicle flew by */
  attitude: string | undefined
  place?: [lat: number, lng: number]
  /** of their readings, in ms */
  range: [from: number, to: number]
  /** whether the battery's current can be made up for */
  current: boolean
}
export interface MagFitted {
  kind: 'existing' | 'offsets' | 'scale' | 'iron'
  /** the battery's current is made up for */
  motor: boolean
  /** none where the flight doesn't tell enough, or tells what can't be */
  calibration?: MagCalibration
  /** in mGauss, on average */
  error?: number
  /** at `times` of its compass: the field in mGauss, how far that is off, and how far its heading is from the attitude's in degrees */
  lines?: { field: Float64Array[]; error: Float64Array; heading: Float64Array }
}
export interface MagFitResult {
  /** of the earth's field there, in mGauss and degrees */
  strength: number
  declination: number
  inclination: number
  compasses: {
    compass: number
    /** of all directions, those it was turned to, 0 to 1 */
    coverage: number
    /** what the fits are for */
    orientation: number
    /** the mount that fits best, and how many times worse the next is; none for a compass inside the autopilot */
    mounted?: { best: number; ratio: number; wrong: boolean }
    times: Float64Array
    /** the field there should be */
    field: Float64Array[]
    fits: MagFitted[]
  }[]
  current?: { x: Float64Array; y: Float64Array }
}
export type SensorFact = 'use' | 'external' | 'calibrated' | 'ironCalibrated' | 'motorCalibrated' | 'windCompensated' | 'healthy' | 'accelCalibrated' | 'gyroCalibrated' | 'accelWarm' | 'gyroWarm' | 'accelHealthy' | 'gyroHealthy'
export interface HardwareSensor {
  kind: 'imu' | 'compass' | 'baro' | 'airspeed' | 'gps' | 'rangefinder' | 'flow' | 'visual'
  number: number
  /** the parameters with its device IDs: two for a gyro and an accelerometer that are not one part. `node`: the name of the DroneCAN node it is on */
  parts: { param: string; id: number; label?: 'Gyro' | 'Accelerometer'; node?: string }[]
  facts: { fact: SensorFact; ok: boolean }[]
  primary?: boolean
  type?: { param: string; value: number }
  /** what the vehicle found it to be */
  device?: string
  node?: string
  /** from the center of gravity: forward, right and down in meters. `second`: the other antenna of a GPS with two */
  position?: Three
  second?: Three
}
/** On DroneCAN. `bus` from 0, where the log tells. */
export interface HardwareNode { bus?: number; node: number; name: string; version: string; hash: string; uid: string }
export interface HardwareOutput { output: number; function: number; can: { driver: number; as: 'esc' | 'servo' | 'himark'; number: number }[] }
/** `protocol`: SERIALn_PROTOCOL of a port. `limit`: the most there can be, `rough` where that is a guess. `least`: how far its axis goes either way at least. Times in ms. */
export interface HardwareGraph {
  name: string
  unit: string
  lines: { label: string; x: Float64Array; y: Float64Array }[]
  protocol?: number | undefined
  detail?: string | undefined
  baud?: number
  limit?: number
  rough?: boolean
  least?: number
  /** it is on or off */
  steps?: boolean
}
export interface HardwareReport {
  firmware?: string
  /** its operating system */
  system?: string
  /** of its commit */
  hash?: string
  board?: string
  boardId?: number
  vehicle?: { name: string; frame: { param: string; value: number }[] }
  sensors: HardwareSensor[]
  nodes: HardwareNode[]
  outputs: HardwareOutput[]
  /** each restart by the watchdog, and it as a line for ArduPilot's decoder */
  watchdogs: { rows: [name: string, value: string][]; line: string }[]
  /** ArduPilot's internal errors as they came */
  errors: { time: number; errors: string[]; line: number; count: number }[]
  /** the errors of the coprocessor for the outputs */
  coprocessor?: { what: 'status' | 'autopilot' | 'iomcu' | 'delayed'; count: number }[] | undefined
  /** arming checks are skipped */
  unchecked: boolean
  /** it has a dump of a crash */
  crashed: boolean
  /** it has a mission, a fence or rally points */
  plans: boolean
  files: { name: string; size: number }[]
  graphs: HardwareGraph[]
  sizes: { type: string; count: number; bytes: number }[]
}
export type AnalysisStatus = 'GOOD' | 'WARN' | 'FAIL' | 'NA' | 'UNKNOWN'
/** TP's Auto Analysis. `text` is the report as TP's LogAnalyzer prints it. */
export interface LogAnalysis {
  facts: { name: string; value: string }[]
  tests: { name: string; status: AnalysisStatus; message: string }[]
  text: string
}
export interface MagOffsets { compass: string; /** the offsets the log was made with, where it says */ old: [number, number, number] | null; offsets: [number, number, number]; /** of the ellipsoid */ diagonals: [number, number, number]; offDiagonals: [number, number, number]; /** how far the points are from it, root mean square */ error: number; points: number }
/**
 * What a log can be turned into. `kmz`: TP's KML, zipped. `gpx`. `log`: a .bin as text. `csv`: every message, or the `types`
 * asked for. `param`. `waypoints`: each mission and the rally points. `mat`: MATLAB. `rinex`: raw GPS. `dashware`. `rtcm`: the
 * corrections a telemetry log has. `split`: a .bin in `pieces`. `anonymous`: positions moved by an unknown distance. `files`:
 * the files a log has in FILE messages.
 * `tour`: the flight seen from the vehicle, which `kmz` makes too.
 */
export const LOG_FORMATS = ['kmz', 'tour', 'gpx', 'log', 'csv', 'param', 'waypoints', 'mat', 'rinex', 'dashware', 'rtcm', 'split', 'anonymous', 'files'] as const
export type LogFormatName = (typeof LOG_FORMATS)[number]

const id = z.string()
const fftSize = z.number().int().min(256).max(16_384).refine((n) => (n & (n - 1)) === 0, 'a power of 2')
/** a controller is logged far slower than a gyro */
const pidSize = z.number().int().min(64).max(16_384).refine((n) => (n & (n - 1)) === 0, 'a power of 2')
const gyroKind = z.enum(['batch', 'raw'])
const types = z.array(z.string().min(1))
export const logsServicesMethods = {
  /** Reads where its messages are. A gigabyte takes seconds; cancelling closes it. */
  'logs.open': method(z.object({ path: z.string() })).returns<OpenLogInfo, Progress>(),
  'logs.close': method(z.object({ id })).returns<void>(),
  /**
   * Lines of a graph from `from` to `to` (all of it when left out), each in at most four points per pixel of `width`, with the
   * lowest and highest of each kept. The whole line is read the first time, so zooming answers at once.
   */
  'logs.series': method(z.object({ id, items: z.array(item).min(1).max(64), from: z.number().optional(), to: z.number().optional(), width: z.number().int().min(1).max(20_000) }))
    .returns<{ series: LogSeries[] }, Progress>(),
  /** The table: rows `from` on of those of the types asked for, or of all with none. `total` is how many there are. */
  'logs.rows': method(z.object({ id, types, from: z.number().int().min(0), count: z.number().int().min(1).max(5000) }))
    .returns<{ total: number; rows: LogRow[]; /** the fields of each type among them */ fields: Record<string, string[]> }, Progress>(),
  /** Which row of that table is the first at or after a time, for a click on the graph. */
  'logs.rowAt': method(z.object({ id, types, timeMs: z.number() })).returns<{ row: number }>(),
  'logs.modes': method(z.object({ id })).returns<LogMode[]>(),
  /** EV, ERR and MSG messages; STATUSTEXT and arming in a telemetry log. */
  'logs.events': method(z.object({ id })).returns<LogEvent[]>(),
  'logs.params': method(z.object({ id })).returns<LogParam[]>(),
  /** For the map: the GPS and POS tracks, at most `most` points each, the photos and the missions. */
  'logs.map': method(z.object({ id, most: z.number().int().min(10).max(200_000).default(10_000) }))
    .returns<{ tracks: LogTrack[]; photos: TrackPoint[]; missions: LogCommand[][] }>(),
  /** TP's ready-made graphs. Without `all`, those this log has something for. */
  'logs.presets': method(z.object({ id, all: z.boolean().default(false) })).returns<LogGraphPreset[]>(),
  /** Says what is wrong with an expression; null when it is good. */
  'logs.checkExpression': method(z.object({ expression: z.string().max(4000) })).returns<string | null>(),
  /** ArduPilot's description of its messages and fields, with the names of their bits: what is on disk, fetched when there is none. */
  'logs.docs': method(z.object({ id })).returns<MessageDoc[] | null>(),
  'logs.fftSources': method(z.object({ id })).returns<FftSource[]>(),
  /** The average spectrum from `from` to `to`, of each axis. */
  'logs.fft': method(z.object({ id, source: z.string(), size: fftSize.default(1024), from: z.number().optional(), to: z.number().optional() })).returns<FftResult, Progress>(),
  /** A 16-bit PCM .wav's, as TP's FFT window takes one. */
  'logs.fftWav': method(z.object({ path: z.string(), size: fftSize.default(1024) })).returns<FftResult>(),
  'logs.spectrogram': method(z.object({ id, source: z.string(), axis: z.number().int().min(0).max(2), size: fftSize.default(1024), from: z.number().optional(), to: z.number().optional() }))
    .returns<SpectrogramResult, Progress>(),
  /** The rate controllers a log has the messages and parameters of, and one of them. */
  'logs.pidSources': method(z.object({ id })).returns<{ id: string; type: string; name: string }[]>(),
  'logs.pidAxis': method(z.object({ id, axis: z.string() })).returns<PidAxis, Progress>(),
  'logs.pid': method(z.object({ id, axis: z.string(), size: pidSize, from: z.number().optional(), to: z.number().optional() })).returns<PidResult, Progress>(),
  'logs.pidSpectrogram': method(z.object({ id, axis: z.string(), key: z.enum(PID_KEYS), size: pidSize })).returns<SpectrogramResult, Progress>(),
  /** The gyros whose filters can be looked at, one of them with its filters, and its spectrogram: as logged, or after the filters asked for. */
  'logs.gyros': method(z.object({ id })).returns<GyroInfo>(),
  'logs.filterReview': method(z.object({ id, kind: gyroKind, sensor: z.number().int().min(0).max(2), size: pidSize, settings: filterSettings, from: z.number().optional(), to: z.number().optional() })).returns<FilterReview, Progress>(),
  'logs.gyroSpectrogram': method(z.object({ id, kind: gyroKind, sensor: z.number().int().min(0).max(2), axis: z.number().int().min(0).max(2), after: z.boolean(), size: pidSize, settings: filterSettings.optional() })).returns<SpectrogramResult, Progress>(),
  /** The compasses of a log, and every calibration its flight gives them. */
  'logs.magSetup': method(z.object({ id })).returns<MagSetup>(),
  'logs.magFit': method(z.object({ id, attitude: z.string(), lat: z.number(), lng: z.number(), from: z.number().optional(), to: z.number().optional(), mounts: z.record(z.string(), z.enum(['square', 'all'])) })).returns<MagFitResult, Progress>(),
  'logs.hardware': method(z.object({ id })).returns<HardwareReport, Progress>(),
  'logs.analyze': method(z.object({ id })).returns<LogAnalysis, Progress>(),
  /** TP's Mag Offsets from Log: for each compass of a .bin, .log or .tlog. */
  'logs.magOffsets': method(z.object({ path: z.string() })).returns<MagOffsets[], Progress>(),
  /**
   * Turns logs into other files, beside each log with its name (`folder`: there instead). One that fails doesn't stop the
   * rest. Cancelled, the file being written goes.
   */
  'logs.convert': method(z.object({
    paths: z.array(z.string()).min(1), to: z.enum(LOG_FORMATS), folder: z.string().optional(),
    types: z.array(z.string().min(1)).optional(), pieces: z.number().int().min(2).max(100).optional(),
    /** degrees each position of an anonymous log is moved; else some distance between half a degree and two */
    offset: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).optional(),
  })).returns<{ files: string[]; failed: { path: string; error: string }[] }, Progress>(),
  /** Every log under the log folder, newest first. Reads the new and changed ones; stopped, those read are remembered. */
  'logs.index': method(z.object({ folder: z.string().optional() })).returns<LogIndexEntry[], LogIndexProgress>(),
  /** Deletes logs of the folder that was listed, each with what is named after it ("00.tlog.jpg") and a .tlog's .rlog. */
  'logs.delete': method(z.object({ paths: z.array(z.string()).min(1), folder: z.string().optional() })).returns<{ deleted: number; failed: string[] }>(),
} as const
