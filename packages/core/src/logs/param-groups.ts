/** Parameters that are one vehicle's own, by what they are for: left out of a file for others. As ArduPilot's Hardware Report sorts them (github.com/ArduPilot/WebTools, HardwareReport, GPL v3). */
import type { LogParam } from './query.ts'

export interface ParamGroup { id: string; part: string; label: string; of: RegExp }
const group = (part: string, label: string, of: RegExp): ParamGroup => ({ id: `${part} ${label}`, part, label, of })
export const PARAM_GROUPS: readonly ParamGroup[] = [
  group('IMU', 'Gyro', /^INS\d?_GYR\d?(OFFS_[XYZ]|_ID|_CALTEMP)$/), group('IMU', 'Accelerometer', /^INS\d?_ACC\d?((OFFS|SCAL)_[XYZ]|_ID|_CALTEMP)$/), group('IMU', 'Use', /^INS\d?_USE\d?$/), group('IMU', 'Position', /^INS\d?_POS\d?_[XYZ]$/),
  group('Compass', 'Calibration', /^COMPASS_((OFS|DIA|ODI|MOT)\d?_[XYZ]|(SCALE|ORIENT)\d?)$/), group('Compass', 'Order', /^COMPASS_PRIO\d_ID$/), group('Compass', 'IDs', /^COMPASS_(DEV_ID\d?|EXTERNAL|EXTERN\d)$/), group('Compass', 'Use', /^COMPASS_USE\d?$/), group('Compass', 'Declination', /^COMPASS_DEC$/),
  group('Barometer', 'Calibration', /^BARO\d_GND_PRESS$/), group('Barometer', 'IDs', /^BARO\d_DEVID$/), group('Barometer', 'Wind compensation', /^BARO\d_WCF_/),
  group('Airspeed', 'Type', /^ARSPD\d?_(TYPE|DEVID|BUS|PIN|PSI_RANGE|TUBE_ORDE?R|SKIP_CAL)$/), group('Airspeed', 'Calibration', /^ARSPD\d?_(OFFSET|RATIO|AUTOCAL)$/), group('Airspeed', 'Use', /^ARSPD\d?_USE$/),
  group('Attitude', 'Trim', /^AHRS_TRIM_[XYZ]$/), group('Attitude', 'Orientation', /^AHRS_ORIENTATION$/),
  group('RC', 'Calibration', /^RC\d+_(MIN|MAX|TRIM)$/), group('RC', 'Reversals', /^RC\d+_REVERSED$/), group('RC', 'Dead zones', /^RC\d+_DZ$/), group('RC', 'Options', /^RC\d+_OPTION$/), group('RC', 'Flight modes', /^FLTMODE(_CH|\d)$/),
  group('Other', 'Stream rates', /^(SR|MAV)\d+_(RAW_SENS|EXT_STAT|RC_CHAN|RAW_CTRL|POSITION|EXTRA[123]|PARAMS|ADSB|OPTIONS)$/), group('Other', 'OSD', /^OSD\d?_/),
]
/** What the vehicle counts itself, and what can't be written. */
const NEVER = new Set(['STAT_BOOTCNT', 'STAT_FLTTIME', 'STAT_RUNTIME', 'STAT_RESET', 'STAT_FLTCNT', 'STAT_DISTFLWN', 'SYS_NUM_RESETS', 'FORMAT_VERSION', 'MIS_TOTAL', 'FENCE_TOTAL', 'RALLY_TOTAL'])
export const isChanged = (p: LogParam): boolean => p.default === undefined || p.value !== p.default
/** What makes another vehicle fly as this one: without what is its own, but for the groups in `also`. */
export const sharedParams = (params: readonly LogParam[], also: ReadonlySet<string>): LogParam[] =>
  params.filter((p) => !NEVER.has(p.name) && !PARAM_GROUPS.some((g) => g.of.test(p.name) && !also.has(g.id)))
