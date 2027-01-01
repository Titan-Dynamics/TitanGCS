/** The frequencies of a signal over time, as a picture under a plot: it moves with the plots above it, and lines can go over it. */
import { useMemo } from 'react'
import type { SpectrogramResult } from '@tgcs/core/api/services-logs.ts'
import { significant } from '@tgcs/core/util/number.ts'
import { TimePlot, type Column, type PlotPicture, type PlotSeries, type Range } from '../../plots/index.ts'
import { colorTable } from '../spectrum.ts'
import { SINCE, YROOM } from './shared.tsx'

const MOST = 4000
/** The darkest and the lightest: what is under nearly all of it, and over. */
function colorsOf(db: Float32Array): [min: number, max: number] {
  const some = Float32Array.from({ length: Math.min(20_000, db.length) }, (_, i) => db[Math.floor((i * db.length) / Math.min(20_000, db.length))]!).sort()
  return [Math.max(some[Math.floor(some.length * 0.1)] ?? 0, (some.at(-1) ?? 0) - 120), some[Math.floor(some.length * 0.999)] ?? 1]
}
/** A column for each even step of time, with nothing where the log has none. */
function pictureOf(r: SpectrogramResult): PlotPicture | undefined {
  const n = r.times.length, rows = r.freq.length, top = r.freq.at(-1) ?? 0
  if (!n || !top) return undefined
  let step = Infinity
  for (let i = 1; i < n; i++) step = Math.min(step, r.times[i]! - r.times[i - 1]!)
  if (!Number.isFinite(step) || step <= 0) step = 1000
  const from = r.times[0]! - step / 2, to = r.times[n - 1]! + step / 2, columns = Math.min(MOST, Math.max(1, Math.round((to - from) / step))), each = (to - from) / columns
  const [min, max] = colorsOf(r.db), span = Math.max(1e-6, max - min), canvas = document.createElement('canvas')
  canvas.width = columns
  canvas.height = rows
  const c = canvas.getContext('2d'), out = new ImageData(columns, rows)
  if (!c) return undefined
  const near = new Int32Array(columns).fill(-1)
  for (let x = 0, k = 0; x < columns; x++) {
    const t = from + (x + 0.5) * each
    while (k < n - 1 && Math.abs(r.times[k + 1]! - t) <= Math.abs(r.times[k]! - t)) k++
    if (Math.abs(r.times[k]! - t) > step * 1.01) continue
    near[x] = k
    for (let y = 0; y < rows; y++) {
      const i = Math.max(0, Math.min(255, Math.round(((r.db[k * rows + y]! - min) / span) * 255))) || 0, o = ((rows - 1 - y) * columns + x) * 4
      out.data[o] = colorTable[i * 3]!
      out.data[o + 1] = colorTable[i * 3 + 1]!
      out.data[o + 2] = colorTable[i * 3 + 2]!
      out.data[o + 3] = 255
    }
  }
  c.putImageData(out, 0, 0)
  return {
    image: canvas, x: [from / 1000, to / 1000], y: [0, top],
    text: (x, y) => {
      const k = near[Math.floor((x * 1000 - from) / each)] ?? -1, row = Math.round((y / top) * (rows - 1))
      return k < 0 || row < 0 || row >= rows ? undefined : `${significant(r.freq[row]!, 4)} Hz  ${(r.db[k * rows + row] ?? NaN).toFixed(0)} dB`
    },
  }
}
const hz = (y: number) => `${Math.round(y)} Hz`
const nothing: PlotSeries[] = [{ label: '', color: '--t3', alpha: 0, helper: true }]
export function Waterfall({ label, r, all, view, onView, sync, lines, data }: {
  label: string; r: SpectrogramResult | undefined; all: Range; view: Range | undefined; onView: (view: Range | undefined) => void; sync: string; lines?: readonly PlotSeries[]; data?: readonly Column[]
}) {
  const picture = useMemo(() => r && pictureOf(r), [r]), drawn = lines?.length && data && data.length > lines.length
  const empty = useMemo((): Column[] => [[...all], [0, 0]], [all])
  return <TimePlot label={label} series={drawn ? lines : nothing} data={drawn ? data : empty} picture={picture} left={picture?.y ?? [0, 1]} all={all} view={view} onView={onView} sync={sync} {...SINCE} yText={hz} yRoom={YROOM} />
}
