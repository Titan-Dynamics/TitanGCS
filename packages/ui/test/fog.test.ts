/** The haze of the views from the vehicle, put into MapLibre's ground shaders. map/fog.ts */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { fogFragment, fogVertex, skyUnder } from '../src/map/fog.ts'
import { SKY, TERRAIN } from '../src/map/internals.ts'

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
it('gives the sky the air’s color under the line it ends at, where MapLibre’s draws nothing: a dark bar stood between the ground’s far end and the sky', () => {
  const bundle = readFileSync(fileURLToPath(import.meta.resolve('maplibre-gl')), 'utf8')
  for (const line of Object.values(SKY)) expect(bundle, line).toContain(line)
  // the sky's shader as the MapLibre the app has reads: over its line the sky, and after that nothing more than its last line
  const sky = /uniform vec4 u_sky_color;uniform vec4 u_horizon_color;[\s\S]*?fragColor\*=mix\(1\.0,opacity,u_sky_blend\);\}/.exec(bundle)![0]
  const under = skyUnder(sky)!
  expect(under.startsWith('uniform float u_tgcs_under;uniform vec4 u_sky_color;')).toBe(true)
  expect(under).toContain('{fragColor=u_sky_color;}} else {fragColor=u_horizon_color*u_tgcs_under;}fragColor*=mix(1.0,opacity,u_sky_blend);}')
  // the ground's shader is not the sky's, nor the sky's the ground's
  expect(skyUnder(`uniform sampler2D u_texture;${TERRAIN.fragmentIn}${TERRAIN.fragmentEnd}`)).toBeUndefined()
  expect([fogFragment(sky), fogVertex(sky), skyUnder('void main() {}')]).toEqual([undefined, undefined, undefined])
})
