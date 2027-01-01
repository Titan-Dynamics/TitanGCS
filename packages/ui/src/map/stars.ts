/** What is round the globe of a map that is zoomed out (globe.ts): the dark of space, its stars, and the air along the Earth's edge. */
import type { CustomLayerInterface, Map as GlMap } from 'maplibre-gl'
import { BufferAttribute, BufferGeometry, Camera, GLSL3, Mesh, PlaneGeometry, Points, RawShaderMaterial, Scene, Vector2, Vector3, type IUniform } from 'three'
import { DEG } from '@tgcs/core/util/math.ts'
import { pixelRatio } from '../stores/form.ts'
import { rgbOf, type TokenName } from '../theme/tokens.ts'
import { isGlobe } from './globe.ts'
import { isReady, rendererOf } from './scene3d.ts'

/** space is there up to the first of these zooms, MapLibre's, and gone by the second, where the tilted map has its sky */
const SPACE = [6, 8.5] as const
/** how wide the stars are seen, in degrees: from straight above the camera itself has next to no perspective (camera.ts fovFor), and would see none go by */
const WIDE = 50
const MANY = 11_000, BAND = 16_000
/** which way the Milky Way's plane faces, from the Earth's middle, about as it does */
const POLE = new Vector3(-0.19, 0.46, -0.87).normalize()

/** the same numbers each time, 0 to 1 */
function numbers(): () => number {
  let a = 20_417
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
}
/** Which way each star is from the Earth's middle, how bright it is, and how blue or red. Most are faint, and the faintest lie along the Milky Way. */
function sown(): BufferGeometry {
  const next = numbers(), at = new Float32Array((MANY + BAND) * 3), look = new Float32Array((MANY + BAND) * 2), d = new Vector3()
  for (let i = 0; i < MANY + BAND; i++) {
    const z = 2 * next() - 1, round = 2 * Math.PI * next(), r = Math.sqrt(1 - z * z)
    d.set(r * Math.cos(round), r * Math.sin(round), z)
    // drawn in towards the plane
    if (i >= MANY) d.addScaledVector(POLE, d.dot(POLE) * (0.22 * next() - 1)).normalize()
    at.set([d.x, d.y, d.z], i * 3)
    look.set([i < MANY ? 0.28 + 0.72 * next() ** 9 : 0.12 + 0.2 * next() ** 2, 2 * next() - 1], i * 2)
  }
  return new BufferGeometry().setAttribute('position', new BufferAttribute(at, 3)).setAttribute('look', new BufferAttribute(look, 2))
}

// The view's axes among the stars: right, up and ahead.
const axes = `precision highp float;
uniform vec3 right, up, ahead;
uniform vec2 wide;
uniform float amount;`
const starVertex = `${axes}
in vec3 position;
in vec2 look;
uniform float dpr;
out vec2 seen;
void main() {
  float deep = dot(position,ahead);
  seen = look;
  gl_PointSize = dpr*(1.1+2.6*look.x*look.x);
  gl_Position = deep > .05 ? vec4(dot(position,right)/wide.x,dot(position,up)/wide.y,.999999*deep,deep) : vec4(2.,2.,2.,1.);
}`
const starFragment = `precision highp float;
in vec2 seen;
uniform vec3 star;
uniform float amount;
out vec4 color;
void main() {
  float far = length(gl_PointCoord-.5)*2., light = seen.x*(1.-smoothstep(.35,1.,far))*amount;
  vec3 tint = seen.y > 0. ? mix(vec3(1.),vec3(1.,.80,.62),seen.y*seen.y) : mix(vec3(1.),vec3(.68,.82,1.),seen.y*seen.y);
  color = vec4(star*tint*light,0.);
}`
const fillVertex = `${axes}
in vec3 position;
out vec2 ndc;
out vec3 way;
void main() {
  ndc = position.xy*2.;
  way = ahead+right*wide.x*ndc.x+up*wide.y*ndc.y;
  gl_Position = vec4(ndc,.999999,1.);
}`
const spaceFragment = `precision highp float;
in vec3 way;
uniform vec3 back, star, pole;
uniform float amount;
out vec4 color;
float hash(vec3 p) { p = fract(p*.3183099+.1); p *= 17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f*f*(3.-2.*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
    mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);
}
void main() {
  // the Milky Way: light about its plane, with dark clouds of dust in it
  vec3 d = normalize(way);
  float off = dot(d,pole), dust = noise(d*5.)*.5+noise(d*11.)*.3+noise(d*23.)*.2;
  float glow = exp(-off*off*38.)*(.35+.9*dust)*(1.-.75*exp(-off*off*420.)*smoothstep(.35,.7,dust));
  color = vec4(back+star*vec3(.62,.72,1.)*.13*glow,1.)*amount;
}`
// The air along the Earth's edge, by how far from its middle the look goes past it: outside it thins out, and over the ground it
// comes in towards the edge.
const airFragment = `precision highp float;
in vec2 ndc;
uniform vec3 air;
uniform vec2 eye, across; // the half view at the Earth's middle and at 1 from the eye, in the Earth's radii
uniform float drop, amount; // how far the Earth's middle is under the view's
out vec4 color;
void main() {
  vec3 look = normalize(vec3(across*ndc,-1.));
  vec3 q = vec3(eye*ndc+vec2(0.,drop),0.);
  float along = dot(q,look), past = sqrt(max(0.,dot(q,q)-along*along));
  float light = past > 1. ? .2*exp(-(past-1.)*45.)+.04*exp(-(past-1.)*10.) : .2*exp(-(1.-past)*34.);
  color = vec4(air*light,light*.6)*amount;
}`

export const STARS = 'stars'
function starsOf(map: GlMap): CustomLayerInterface {
  const camera = new Camera(), scene = new Scene(), rgb = (name: TokenName) => new Vector3(...rgbOf(name)).divideScalar(255)
  const u = {
    right: { value: new Vector3() }, up: { value: new Vector3() }, ahead: { value: new Vector3() }, wide: { value: new Vector2() }, amount: { value: 0 }, dpr: { value: 1 },
    back: { value: new Vector3() }, star: { value: new Vector3() }, air: { value: new Vector3() }, pole: { value: POLE },
    eye: { value: new Vector2() }, across: { value: new Vector2() }, drop: { value: 0 },
  } satisfies Record<string, IUniform>
  const made = { uniforms: u, glslVersion: GLSL3, transparent: true, premultipliedAlpha: true, depthWrite: false }
  const all = [
    new Mesh(new PlaneGeometry(1, 1), new RawShaderMaterial({ ...made, vertexShader: fillVertex, fragmentShader: spaceFragment })),
    new Points(sown(), new RawShaderMaterial({ ...made, vertexShader: starVertex, fragmentShader: starFragment })),
    new Mesh(new PlaneGeometry(1, 1), new RawShaderMaterial({ ...made, vertexShader: fillVertex, fragmentShader: airFragment, depthTest: false })),
  ]
  all.forEach((each, i) => scene.add(Object.assign(each, { renderOrder: i, frustumCulled: false, matrixAutoUpdate: false })))
  return {
    id: STARS, type: 'custom', renderingMode: '3d',
    render(gl) {
      const zoom = map.getZoom(), amount = Math.min(1, Math.max(0, (SPACE[1] - zoom) / (SPACE[1] - SPACE[0])))
      if (!isGlobe() || amount === 0) return
      const renderer = rendererOf(map, gl)
      if (!isReady(map, renderer, scene, camera)) return
      const { lat, lng } = map.getCenter(), pitch = map.getPitch() * DEG, bearing = map.getBearing() * DEG, [sy, cy, sx, cx] = [Math.sin(lat * DEG), Math.cos(lat * DEG), Math.sin(lng * DEG), Math.cos(lng * DEG)]
      const out = new Vector3(sx * cy, sy, cx * cy), east = new Vector3(cx, 0, -sx), north = new Vector3(-sx * sy, cy, -cx * sy)
      const head = north.clone().multiplyScalar(Math.cos(bearing)).addScaledVector(east, Math.sin(bearing))
      u.right.value.copy(east).multiplyScalar(Math.cos(bearing)).addScaledVector(north, -Math.sin(bearing))
      u.ahead.value.copy(out).multiplyScalar(-Math.cos(pitch)).addScaledVector(head, Math.sin(pitch))
      u.up.value.copy(head).multiplyScalar(Math.cos(pitch)).addScaledVector(out, Math.sin(pitch))
      const shape = gl.drawingBufferWidth / gl.drawingBufferHeight, half = Math.tan(WIDE / 2 * DEG)
      u.wide.value.set(half * shape, half)
      // the Earth in its own radii: MapLibre has it as large at the middle of the view as the flat map there
      const own = Math.tan(map.getVerticalFieldOfView() / 2 * DEG), radius = 512 * 2 ** zoom / (2 * Math.PI * cy), away = map.getCanvas().clientHeight / 2 / own / radius + Math.cos(pitch)
      u.across.value.set(own * shape, own)
      u.eye.value.copy(u.across.value).multiplyScalar(away)
      u.drop.value = Math.sin(pitch)
      u.amount.value = amount
      u.dpr.value = pixelRatio()
      u.back.value.copy(rgb('map.space.back'))
      u.star.value.copy(rgb('map.space.star'))
      u.air.value.copy(rgb('map.space.air'))
      renderer.render(scene, camera)
    },
    onRemove() { for (const each of all) { each.geometry.dispose(); each.material.dispose() } },
  }
}
/** Puts them on a map that tilts. They are drawn only round a globe. */
export function addStars(map: GlMap): void {
  const add = () => { try { if (!map.getLayer(STARS)) map.addLayer(starsOf(map)) } catch { /* gone, or between two styles */ } }
  add()
  map.on('styledata', add)
}
