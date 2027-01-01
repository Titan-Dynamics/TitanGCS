import { axisText, niceStep } from '@tgcs/core/mission/profile.ts'
import { useEffect, useRef } from 'react'
import { readField } from '../../../stores/index.ts'

interface Plot { title: string; asked: string; got: string }
/** What a parameter makes the vehicle follow, where it tells both what is asked and what it does. */
export function plotFor(name: string): Plot | undefined {
  if (/RLL|ROLL/.test(name)) return { title: 'Roll, live', asked: 'nav_roll', got: 'roll' }
  if (/PTCH|_PIT_|PITCH/.test(name)) return { title: 'Pitch, live', asked: 'nav_pitch', got: 'pitch' }
  if (/^(AIRSPEED|ARSP|TECS_TIME)/.test(name)) return { title: 'Airspeed, live', asked: 'targetairspeed', got: 'airspeed' }
  if (/^(TECS|PSC_(D|POSZ|VELZ|ACCZ)|Q_P_(D|POSZ|VELZ|ACCZ)|ALT2)/.test(name)) return { title: 'Altitude, live', asked: 'targetalt', got: 'alt' }
  return undefined
}
const SECONDS = 12, EVERY = 100
export function LivePlot({ title, asked, got }: Plot) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const points: [number, number][] = []
    const timer = setInterval(() => {
      const c = canvas.current, g = c?.getContext('2d')
      if (!c || !g) return
      points.push([readField(asked) ?? NaN, readField(got) ?? NaN])
      if (points.length > (SECONDS * 1000) / EVERY) points.shift()
      const scale = devicePixelRatio, w = c.clientWidth, h = c.clientHeight, all = points.flat().filter(Number.isFinite)
      c.width = w * scale
      c.height = h * scale
      g.scale(scale, scale)
      if (all.length === 0) return
      // a small wobble isn't made to look large
      const middle = (Math.min(...all) + Math.max(...all)) / 2, half = Math.max(2.5, (Math.max(...all) - Math.min(...all)) / 2) * 1.15
      const style = getComputedStyle(c), y = (v: number) => h / 2 - ((v - middle) / half) * (h / 2)
      const step = niceStep((2 * half) / 6), ticks: number[] = []
      for (let v = Math.ceil((middle - half) / step) * step; v <= middle + half; v += step) if (y(v) > 9 && y(v) < h - 9) ticks.push(v)
      g.fillStyle = style.getPropertyValue('--sep')
      for (const v of ticks) g.fillRect(0, Math.round(y(v)), w, 1)
      for (const [i, color] of [style.getPropertyValue('--t1'), style.getPropertyValue('--cy')].entries()) {
        g.beginPath()
        g.strokeStyle = color
        g.lineWidth = 1.75
        points.forEach((p, n) => g.lineTo((n * EVERY * w) / (SECONDS * 1000), y(p[i]!)))
        g.stroke()
      }
      // the values, over the lines and edged in the ground to be read on them
      g.font = `600 11px ${style.fontFamily}`
      g.textBaseline = 'middle'
      g.lineJoin = 'round'
      g.lineWidth = 4
      g.strokeStyle = style.backgroundColor
      g.fillStyle = style.getPropertyValue('--t2')
      for (const v of ticks) {
        const text = axisText(v, step)
        g.strokeText(text, 6, y(v))
        g.fillText(text, 6, y(v))
      }
    }, EVERY)
    return () => clearInterval(timer)
  }, [asked, got])
  return (
    <div className="col g6">
      <div className="fx g10 s12 b"><span className="t2 grow">{title}</span><span>Target</span><span className="cy">Value</span></div>
      <canvas ref={canvas} className="tn-plot" role="img" aria-label={`${title}: what is asked of the vehicle and what it does`} />
    </div>
  )
}
