/** Fog / haze, of the map and of the simulated vehicles' cameras, by the maintainer. */
import { readSetting, useSetting } from '../stores/settings.ts'
import { FOG_FROM, hazeOf } from './air.ts'
import { isLimited } from './quality.ts'

/** Decorative: as much haze as is set; Realtime: clear air, with the fog and the rain there is now (weather-air.ts). Limited has no weather's */
export const FOG = 'Weather_Fog', FOG_DEFAULT = 'Decorative'
export const fogKind = (): string => (isLimited() ? FOG_DEFAULT : readSetting(FOG, FOG_DEFAULT))
export const useFogKind = () => useSetting(FOG, FOG_DEFAULT)
/** The setting for how hazy it is, in percent: 0 is clear air and 100 is thick with it (air.ts). It is the same at every Time of day. */
export const HAZE = 'Map_Haze', HAZE_DEFAULT = 10
/** 0 for none, and the more the thicker */
export const haze = (): number => (fogKind() === 'Realtime' ? 0 : hazeOf(readSetting(HAZE, HAZE_DEFAULT)))
/** Whether there may be fog, which the map has a layer for (fog-layer.ts) */
export const mayFog = (): boolean => !isLimited() && (fogKind() === 'Realtime' || haze() > FOG_FROM)
