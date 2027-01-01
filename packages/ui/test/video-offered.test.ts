/** The streams plugins offer (src/video/presets.ts): known by name while offered, and they begin by themselves. */
import { expect, test, vi } from 'vitest'
import { offerStream, onOffered, presets } from '../src/video/presets.ts'

test('an offered stream is a preset that begins by itself, until it is taken back', () => {
  const told = vi.fn(), off = onOffered(told)
  const back = offerStream({ label: 'My Radio', url: 'rtsp://127.0.0.1:8560/cam' })
  expect(presets().find((p) => p.label === 'My Radio')).toEqual({ label: 'My Radio', url: 'rtsp://127.0.0.1:8560/cam', on: true, source: { kind: 'rtsp', url: 'rtsp://127.0.0.1:8560/cam' } })
  expect(told).toHaveBeenCalledTimes(1)
  back()
  expect(presets().some((p) => p.label === 'My Radio')).toBe(false)
  expect(told).toHaveBeenCalledTimes(2)
  off()
})
