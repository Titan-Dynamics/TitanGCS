/**
 * SETUP's Optional, TP's Optional Hardware, in TP InitialSetup.cs' order and with its conditions. Its Joystick is not among
 * them, by the maintainer: it has its mark on the top bar and a window (joystick/joystick.windows.ts). Those used most are
 * before the rest, by the maintainer too: Airspeed, DroneCAN, RTK, Camera Gimbal and Compass/Motor Calib at 290 to 294, then
 * ESC Calibration (mandatory.page.ts), FFT Setup and Sik Radio (sik.page.ts) at 296 to 298. Legacy OSD is the last of these.
 * A section stands where its first page does, and Software's is before that.
 */
import { lazy } from '../../../components/lazy.ts'
import type { Page, PageContext } from '../../../shell/PagedScreen.tsx'

const page = (id: string, title: string, order: number, View: Page['View'], more: Partial<Page> = {}): Page => ({ id, title, order, View, section: 'Optional', needs: 'vehicle', ...more })
const isTracker = (c: PageContext) => c.firmware === 'ArduTracker'

export const pages: Page[] = [
  page('airspeed', 'Airspeed', 290, lazy(() => import('./Airspeed.tsx')), { keywords: 'ARSPD pitot' }),
  page('gimbal', 'Camera Gimbal', 293, lazy(() => import('./Gimbal.tsx')), { keywords: 'mount MNT1 shutter camera trigger' }),
  page('compassmot', 'Compass/Motor Calib', 294, lazy(() => import('./CompassMot.tsx')), { keywords: 'compassmot interference current' }),
  page('fft', 'FFT Setup', 297, lazy(() => import('./Fft.tsx')), { keywords: 'INS_LOG_BAT vibration batch sampling' }),
  page('gps-order', 'CAN GPS Order', 306, lazy(() => import('./GpsOrder.tsx')), { keywords: 'GPS1_CAN_OVRIDE DroneCAN node' }),
  page('rangefinder', 'Range Finder', 314, lazy(() => import('./RangeFinder.tsx')), { keywords: 'RNGFND lidar sonar distance' }),
  page('px4flow', 'PX4Flow', 318, lazy(() => import('./Px4Flow.tsx')), { needs: 'none', keywords: 'focus lens' }),
  page('optflow', 'Optical Flow', 320, lazy(() => import('./OpticalFlow.tsx')), { keywords: 'FLOW_TYPE' }),
  page('tracker', 'Antenna tracker', 326, lazy(() => import('./AntennaTracker.tsx')), { shown: isTracker, keywords: 'yaw pitch servo' }),
  page('parachute', 'Parachute', 342, lazy(() => import('./Parachute.tsx')), { keywords: 'CHUTE' }),
  page('osd-telemetry', 'Legacy OSD', 349, lazy(() => import('./Osd.tsx')), { keywords: 'telemetry rates minimosd SR0' }),
]
