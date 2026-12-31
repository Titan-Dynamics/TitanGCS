import { expect, it, vi } from 'vitest'
import type { Map as GlMap } from 'maplibre-gl'
import { Camera, Scene, type WebGLRenderer } from 'three'
import { isReady } from '../src/map/scene3d.ts'

vi.mock('../src/map/sight.ts', () => ({ repaint: vi.fn() }))

it('has a scene wait for its own programs and not for those of another', () => {
  // the rain was gone from the map while the clouds' program was made
  const rain = new Scene(), clouds = new Scene(), made = new Set<object>([rain]), camera = new Camera()
  const renderer = {
    compile: (scene: Scene) => new Set([scene]),
    properties: { get: (of: object) => ({ currentProgram: { isReady: () => made.has(of) } }) },
  } as unknown as WebGLRenderer
  const ready = (scene: Scene) => isReady({} as GlMap, renderer, scene, camera)
  expect(ready(clouds)).toBe(false)
  expect(ready(rain)).toBe(true)
  expect(ready(clouds)).toBe(false)
  made.add(clouds)
  expect(ready(clouds)).toBe(true)
})
