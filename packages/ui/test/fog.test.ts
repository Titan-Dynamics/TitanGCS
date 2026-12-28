/** The haze of the views from the vehicle, put into MapLibre's ground shaders. map/fog.ts */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { fogFragment, fogVertex } from '../src/map/fog.ts'
import { TERRAIN } from '../src/map/internals.ts'

it('finds the lines it goes in after in the MapLibre the app has: with another one the ground would have no haze', () => {
  const bundle = readFileSync(fileURLToPath(import.meta.resolve('maplibre-gl')), 'utf8')
  for (const line of Object.values(TERRAIN)) expect(bundle, line).toContain(line)
})
it('gives the ground its distance and height, and the air over them, and leaves other shaders as they are', () => {
  const vertex = fogVertex(`${TERRAIN.vertexOut}invariant gl_Position;void main() {float ele=1.0;${TERRAIN.vertexEnd}`)!
  expect(vertex).toContain('out highp vec2 v_tgcs_fog;')
  expect(vertex).toContain('v_tgcs_fog=vec2(gl_Position.w,ele);}')
  const fragment = fogFragment(`uniform sampler2D u_texture;${TERRAIN.fragmentIn}${TERRAIN.fragmentEnd}`)!
  expect(fragment).toContain('uniform highp vec4 u_tgcs_fog;')
  expect(fragment).toMatch(/exp\(-tgcsAir\*vec3\(0\.85,1\.2,1\.9\)\);fragColor\.rgb=.*\}$/)
  expect([fogVertex('void main() {}'), fogFragment('void main() {}')]).toEqual([undefined, undefined])
})
