/** The one control of the clouds, on the map and in a simulated vehicle's camera, by the maintainer. */
import { readSetting, useSetting } from '../stores/settings.ts'
import { isLimited } from './quality.ts'

/** it was a switch for the real ones before: stores/moved-settings.ts */
export const CLOUDS = 'Weather_Clouds', CLOUDS_DEFAULT = 'Decorative'
/** Off; Decorative: TP's made-up ones, at its own density; Realtime: those that are there now, by satellites and the forecast. Off with Limited */
export const cloudKind = (): string => (isLimited() ? 'Off' : readSetting(CLOUDS, CLOUDS_DEFAULT))
export const useCloudKind = () => useSetting(CLOUDS, CLOUDS_DEFAULT)
