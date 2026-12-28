/** The weather's clouds as the map last showed them, for what else draws the same sky: the simulated vehicles' cameras (sitl/camera). */
import { create } from 'zustand'
import type { Tiers } from './cloud-map.ts'

export interface ShownSky {
  tiers: Tiers
  /** the forecast's cloud, 0..1, for where no satellite sees */
  forecast: { left: number; top: number; step: number; size: number; cloud: Float32Array } | undefined
  /** no satellite answered: it is all the forecast's */
  alone: boolean
  /** how high the clouds are over the ground and over the sea, m */
  low: number; base: number
}
export const useShownSky = create<{ sky: ShownSky | undefined }>(() => ({ sky: undefined }))
