import { smoothstep } from '@tgcs/core/util/math.ts'

/** Of the distance it is whole at: up to this share of it the way starts at the camera, and from there on ever nearer the tail. */
const HANDS_OVER = 0.7
/**
 * Where the way a vehicle came fades out as it comes up to it, in meters from it: nothing is seen of it from the vehicle to
 * `none`, and all of it from `whole` on. It is whole at three times `rest`, how far behind the vehicle Chase starts, and gone at the
 * camera, over which it would run; or at the vehicle's tail with a camera that is further off than that, or not behind it.
 * By the maintainer. `behind`: how far behind the vehicle the camera is; `far`: how far from it; `span`: the vehicle's length.
 */
export function trailFade({ behind, far, span, rest }: { behind: number; far: number; span: number; rest: number }): { none: number; whole: number } {
  const whole = 3 * rest, tail = Math.min(span / 2, whole / 2), camera = Math.max(tail, Math.min(behind, whole * HANDS_OVER))
  return { none: camera + (tail - camera) * smoothstep(whole * HANDS_OVER, whole, far), whole }
}
