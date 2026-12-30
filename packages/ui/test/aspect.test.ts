import { expect, test } from 'vitest'
import { shapeOf } from '../src/fly/hud/aspect.ts'

test('a video is given the nearer of the HUD’s two shapes', () => {
  const of = (width: number, height: number) => shapeOf({ width, height })
  expect([of(640, 480), of(720, 576), of(720, 480), of(480, 640)]).toEqual(['4:3', '4:3', '4:3', '4:3'])
  expect([of(1280, 720), of(1280, 800), of(2560, 1080)]).toEqual(['16:9', '16:9', '16:9'])
  expect(of(0, 0)).toBe('4:3')
})
