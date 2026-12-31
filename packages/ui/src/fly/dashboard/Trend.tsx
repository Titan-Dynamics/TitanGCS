import { useLayoutEffect, useRef } from 'react'
import { useScreenShown } from '../../shell/shown.ts'
import { useSteady } from '../../stores/steady.ts'
import type { TileLook } from './look.ts'
import { addToTrend, trendDrawn, trendPoints, TREND_STEP_MS, whileAway, type TrendDrawn, type TrendPoint } from './trend-line.ts'

/** The readings by the vehicle and value they are of: a tile moved, or another tab opened for a while, leaves them. */
const kept = new Map<string, TrendPoint[]>()
const pointsOf = (of: string) => { const p = kept.get(of) ?? []; kept.set(of, p); return p }

/**
 * The last minute of a tile's value, behind its number: in its base unit, `least` the least span drawn over the whole height.
 * `read` takes the reading now. It draws again only where its line moves; out of sight it draws nothing, and its readings are
 * taken all the same, so that the minute is whole when it is back.
 */
export function Trend({ read, of, least, live, width, height, look, window = 1 }: { read: () => number; of: string; least: number; live: boolean; width: number; height: number; look: TileLook; window?: number }) {
  const reading = useRef(read)
  useLayoutEffect(() => { reading.current = read })
  const inSight = useScreenShown()
  const [line, setLine] = useSteady<TrendDrawn | undefined>(() => undefined, (was, now) => was?.area === now?.area)
  // drawn before the paint that brings it back in sight, as it is now
  useLayoutEffect(() => {
    const take = () => {
      const points = pointsOf(of), at = Date.now()
      // two tiles can show the same value
      if (live && at - (points.at(-1)?.at ?? 0) > TREND_STEP_MS / 2) addToTrend(points, reading.current(), at)
      return { points, at }
    }
    if (!inSight) return live ? whileAway(take) : undefined
    const draw = () => {
      const { points, at } = take()
      setLine(trendDrawn(trendPoints(points, live ? at : points.at(-1)?.at ?? at, { width, height }, least, window), height))
    }
    draw()
    if (!live) return
    const t = setInterval(draw, TREND_STEP_MS)
    return () => clearInterval(t)
  }, [of, live, least, width, height, window, inSight, setLine])
  if (!line) return null
  return (
    <svg className="trend" width={width} height={height} aria-hidden>
      <polygon points={line.area} fill={look.trendFill} />
      <polyline points={line.line} stroke={look.trend} />
      {look.dot && <circle cx={line.dot[0]} cy={line.dot[1]} r={2.5} fill={look.dot} />}
    </svg>
  )
}
