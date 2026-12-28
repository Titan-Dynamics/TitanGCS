/** The HUD's shape, which its own menu and CONFIG's Planner page change. */
import { useSetting, writeSetting } from '../../stores/index.ts'

export type Aspect = '4:3' | '16:9' | 'free'
/** 4:3 until another is chosen, by the maintainer */
export function useAspect(): Aspect {
  const [wide] = useSetting('HUD_SixteenXNine', false)
  const [free] = useSetting('HUD_Freeform', false)
  return free ? 'free' : wide ? '16:9' : '4:3'
}
export function setAspect(a: Aspect): void {
  if (a !== 'free') writeSetting('HUD_SixteenXNine', a === '16:9')
  writeSetting('HUD_Freeform', a === 'free')
}
