/** The HUD's shape, which its own menu and CONFIG's Planner page change. */
import { useSetting, writeSetting } from '../../stores/index.ts'
import { useVideo } from '../../video/store.ts'

export type Shape = '4:3' | '16:9' | 'free'
/** What is chosen. `auto`: as the video is */
export type Aspect = 'auto' | Shape

const WIDE = 'HUD_SixteenXNine', FREE = 'HUD_Freeform'
/** The one of the two that a picture is nearer to: 14:9 is halfway. 4:3 while there is none. */
export const shapeOf = ({ width, height }: { width: number; height: number }): Shape => (width > 0 && width / height >= 14 / 9 ? '16:9' : '4:3')
/** Auto until another is chosen, by the maintainer */
export function useAspectChoice(): Aspect {
  const [wide] = useSetting(WIDE, ''), [free] = useSetting(FREE, false)
  return free ? 'free' : wide === '' ? 'auto' : wide.toLowerCase() === 'true' ? '16:9' : '4:3'
}
export function useAspect(): Shape {
  const choice = useAspectChoice(), video = useVideo((s) => shapeOf(s.hud))
  return choice === 'auto' ? video : choice
}
export function setAspect(a: Aspect): void {
  if (a !== 'free') writeSetting(WIDE, a === 'auto' ? null : a === '16:9')
  writeSetting(FREE, a === 'free')
}
