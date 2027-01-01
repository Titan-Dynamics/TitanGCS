/**
 * SETUP's Hardware, TP's Mandatory Hardware, in TP InitialSetup.cs' order and with its conditions. By the maintainer three of
 * its pages are under Optional, at its end: ESC Calibration, HW ID and ADSB; and Flight Modes is the first under Software.
 */
import { lazy } from '../../../components/lazy.ts'
import type { Page, PageContext } from '../../../shell/PagedScreen.tsx'

const has = (c: PageContext, ...names: string[]) => names.some((n) => c.params.has(n))
const value = (c: PageContext, name: string) => (c.params.get(name) as { value: number } | undefined)?.value ?? 0
const isPlane = (c: PageContext) => c.firmware === 'ArduPlane' || c.firmware === 'Ateryx'
const isCopter = (c: PageContext) => c.firmware === 'ArduCopter2'
const isQuadplane = (c: PageContext) => isPlane(c) && value(c, 'Q_ENABLE') === 1
const newFrame = (c: PageContext) => has(c, 'FRAME_CLASS', 'Q_FRAME_CLASS')
const page = (id: string, title: string, order: number, View: Page['View'], shown?: Page['shown'], keywords?: string): Page =>
  ({ id, title, order, View, section: 'Hardware', needs: 'vehicle', ...(shown && { shown: (c) => !c.connected || c.params.size === 0 || shown(c) }), ...(keywords && { keywords }) })

/** One that is only listed once the vehicle is known to need it. */
const known = (id: string, title: string, order: number, View: Page['View'], shown: NonNullable<Page['shown']>, keywords?: string): Page => ({ ...page(id, title, order, View, shown, keywords), shown })

export const pages: Page[] = [
  known('heli', 'Heli Setup', 100, lazy(() => import('./Heli.tsx')), (c) => has(c, 'H_SV_MAN', 'H_RSC_MODE', 'H_COL_MIN'), 'swashplate collective rotor tail'),
  // before Copter 3.5
  known('frame-old', 'Frame Type', 105, lazy(() => import('./FrameOld.tsx')), (c) => has(c, 'FRAME') && !newFrame(c)),
  page('frame', 'Frame Type', 110, lazy(() => import('./Frame.tsx')), newFrame, 'FRAME_CLASS FRAME_TYPE'),
  // TP's Accel Calibration and its Compass, as one page by the maintainer
  page('sensors', 'Sensor Calibration', 120, lazy(() => import('./Sensors.tsx')), undefined, 'accel accelerometer level compass magnetometer calibration'),
  page('radio', 'Radio Calibration', 140, lazy(() => import('./Radio.tsx')), undefined, 'RC transmitter bind'),
  page('motors', 'Motor Setup', 150, lazy(() => import('./Motors.tsx')), undefined, 'motor test order'),
  page('servos', 'Servo Output', 160, lazy(() => import('./Servos.tsx')), undefined, 'SERVO_FUNCTION trim'),
  page('surfaces', 'Control Surfaces', 165, lazy(() => import('./Surfaces.tsx')), isPlane, 'aileron elevator rudder reverse'),
  page('serial', 'Serial Ports', 170, lazy(() => import('./Serial.tsx')), undefined, 'UART baud protocol'),
  page('battery', 'Battery Monitor', 190, lazy(() => import('./Battery.tsx')), undefined, 'voltage current'),
  // before every page of Software, which start at 250 (config/index.ts)
  { ...page('modes', 'Flight Modes', 249, lazy(() => import('./Modes.tsx')), undefined, 'aux functions RC options'), section: 'Software' },
  page('failsafe', 'FailSafe', 210, lazy(() => import('./Failsafe.tsx'))),
  page('initial-tune', 'Initial Tune Params', 220, lazy(() => import('./InitialTune.tsx')), (c) => isCopter(c) || isQuadplane(c), 'props battery'),
  // the third of Optional's, and the two others after the last of its own, 348 (optional/optional.page.ts)
  { ...page('esc', 'ESC Calibration', 296, lazy(() => import('./Esc.tsx'))), section: 'Optional' },
  { ...page('hwid', 'HW ID', 352, lazy(() => import('./HwId.tsx')), undefined, 'sensors device'), section: 'Optional' },
  { ...page('adsb', 'ADS-B', 354, lazy(() => import('./Adsb.tsx')), undefined, 'adsb transponder avoidance'), section: 'Optional' },
]
