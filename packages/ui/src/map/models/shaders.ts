/** What the vehicles' models and the aircraft around are drawn with (ModelLayer.tsx): their shaders, and the materials made of them. */
import { BackSide, DoubleSide, GLSL3, Matrix3, Matrix4, RawShaderMaterial, Vector2, Vector3, Vector4, type IUniform } from 'three'
import type { Look } from '../../map3d/sources.ts'

// A vehicle's model: each corner's part says which color it has: 0 `base`, the first, with the opacity; 1 `second`; 2 its `own`, as the file has it
const vertex = `precision highp float;
in vec3 position;
in vec3 normal;
in float part;
in vec3 own;
uniform mat4 place;
uniform mat3 turn;
uniform vec4 base;
uniform vec3 second;
out vec4 vColor;
out vec3 vNormal;
void main() {
  vNormal = turn * normal;
  vColor = vec4(part < 0.5 ? base.rgb : part < 1.5 ? second : own, base.a);
  gl_Position = place * vec4(position, 1.0);
}`
// at each pixel, so that a rounded side is round
const fragment = `precision highp float;
in vec4 vColor;
in vec3 vNormal;
out vec4 color;
// in the world's directions, so that the shading stays put as it turns
const vec3 light = vec3(0.39801, 0.597022, 0.696526);
void main() {
  color = vec4(vColor.rgb * min(1.0, 0.3 + 0.7 * max(dot(normalize(vNormal), light), 0.0)), vColor.a);
}`

/**
 * An aircraft around, in the views from the side: a ball of light in its color, white at its heart and glowing out, in a
 * circle of that color, square to the camera. TP's 3D map has the circle (Overlays/AdsbOverlay.cs); the ball is the
 * maintainer's. With a theme whose `map.traffic.corners` is on, the four corners of a square round a dot in its place, their
 * lines as wide on the screen whatever their size, over a dark edge: the mark Recon's HUD had for the waypoint.
 */
const glowVertex = `precision highp float;
in vec3 position;
uniform mat4 place;
uniform vec2 size;
out vec2 vAt;
void main() {
  vec4 middle = place * vec4(0.0, 0.0, 0.0, 1.0);
  vAt = position.xy;
  gl_Position = vec4(middle.xy + position.xy * size * middle.w, middle.z, middle.w);
}`
const glowFragment = `precision highp float;
in vec2 vAt;
uniform vec3 tint;
uniform float strength;
// of the corners, in pixels: half their square, 0 for the ball of light; from the middle to the edge of what is drawn; one of the screen's own
uniform vec3 corners;
uniform vec3 casing;
out vec4 color;
void main() {
  if (corners.x > 0.0) {
    vec2 p = abs(vAt) * corners.y;
    float side = corners.x, arm = side * 0.45, one = corners.z;
    // how far from the nearest of a corner's two arms, and from the dot's edge as if it were such a line
    float d = min(length(vec2(p.x - side, max(max(side - arm - p.y, p.y - side), 0.0))), length(vec2(p.y - side, max(max(side - arm - p.x, p.x - side), 0.0))));
    d = min(d, max(length(p) - one * 0.9, 0.0));
    float line = 1.0 - smoothstep(one * 0.9 - 0.5, one * 0.9 + 0.5, d), dark = 1.0 - smoothstep(one * 1.8 - 0.5, one * 1.8 + 0.5, d);
    float all = mix(dark * 0.55, 1.0, line);
    if (all <= 0.0) discard;
    color = vec4(mix(casing, tint, line), all * strength);
    return;
  }
  float r = length(vAt);
  if (r > 1.0) discard;
  float ring = 1.0 - smoothstep(0.0, 0.035, abs(r - 0.93));
  float heart = exp(-r * r * 42.0);
  float bloom = exp(-r * r * 6.0) * 0.6 + exp(-r * r * 1.6) * 0.14;
  float alpha = clamp(max(ring * 0.9, heart + bloom), 0.0, 1.0);
  color = vec4(mix(tint, vec3(1.0), clamp(heart * 0.85 + bloom * 0.15, 0.0, 1.0)), alpha * strength);
}`
/**
 * An aircraft by its category, its model (airspace/models.ts) level at its height and turned to where it heads. Its body is
 * its color where it faces up and darker where it faces aside or down, so that from above it is that color; round it is the
 * map's dark edge, as wide on the screen at any size (its back faces pushed out by it); a propeller or a rotor is a disc of
 * its color, faint and see-through. By the maintainer, where TP has a picture on the 2D map (GMapMarkerADSBPlane).
 */
const bodyVertex = `precision highp float;
in vec3 position;
in vec3 normal;
uniform mat4 place;
uniform mat3 turn;
out vec3 vNormal;
void main() {
  vNormal = turn * normal;
  gl_Position = place * vec4(position, 1.0);
}`
const bodyFragment = `precision highp float;
in vec3 vNormal;
uniform vec4 base;
out vec4 color;
// lit from above, and a little from one side: what faces up is its color, what faces the side of the light a little darker,
// the other side darker still, and below the darkest, so that from the side it has a shape and from above it is as it was
const vec2 side = vec2(0.6, 0.8);
void main() {
  vec3 n = normalize(vNormal);
  color = vec4(base.rgb * clamp(0.75 + 0.25 * n.z + 0.12 * dot(n.xy, side), 0.0, 1.0), base.a);
}`
const edgeVertex = `precision highp float;
in vec3 position;
in vec3 normal;
uniform mat4 place;
uniform vec2 size;
uniform float edge;
void main() {
  vec4 p = place * vec4(position, 1.0), q = place * vec4(position + normal * 0.01, 1.0);
  vec2 out_ = q.xy / q.w - p.xy / p.w;
  float l = length(out_);
  if (l > 1e-7) p.xy += out_ / l * edge * 2.0 / size * p.w;
  gl_Position = p;
}`
const plainVertex = `precision highp float;
in vec3 position;
uniform mat4 place;
void main() {
  gl_Position = place * vec4(position, 1.0);
}`
const plainFragment = `precision highp float;
uniform vec4 base;
out vec4 color;
void main() {
  color = base;
}`

// A person's own GLB file: each corner's place on the material's picture and its own color. Colors are light (linear) until they are written
const ownVertex = `precision highp float;
in vec3 position;
in vec3 normal;
in vec2 uv;
in vec4 tint;
uniform mat4 place;
uniform mat3 turn;
out vec2 vUv;
out vec4 vTint;
out vec3 vNormal;
void main() {
  vUv = uv;
  vTint = tint;
  vNormal = turn * normal;
  gl_Position = place * vec4(position, 1.0);
}`
const ownFragment = `precision highp float;
in vec2 vUv;
in vec4 vTint;
in vec3 vNormal;
uniform vec4 base;
uniform sampler2D map;
uniform bool mapped;
uniform float cutoff;
uniform bool clear;
uniform float seen;
out vec4 color;
// as the app's own models are lit
const vec3 light = vec3(0.39801, 0.597022, 0.696526);
void main() {
  vec4 c = base * vTint;
  if (mapped) c *= texture(map, vUv);
  if (c.a < cutoff) discard;
  vec3 s = mix(c.rgb * 12.92, 1.055 * pow(max(c.rgb, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c.rgb));
  color = vec4(clamp(s, 0.0, 1.0) * min(1.0, 0.3 + 0.7 * max(dot(normalize(vNormal), light), 0.0)), (clear ? c.a : 1.0) * seen);
}`

/** What all the materials of one vehicle's own GLB file share: where it is, how it is turned and how much of it is seen. */
export interface OwnPlace { place: IUniform<Matrix4>; turn: IUniform<Matrix3>; seen: IUniform<number>; [name: string]: IUniform }
export const ownPlace = (): OwnPlace => ({ place: { value: new Matrix4() }, turn: { value: new Matrix3() }, seen: { value: 1 } })
/** A material of a person's own GLB file, as the file has it. */
export const ownMaterial = (at: OwnPlace, look: Look): RawShaderMaterial =>
  new RawShaderMaterial({
    glslVersion: GLSL3, vertexShader: ownVertex, fragmentShader: ownFragment, side: DoubleSide, transparent: look.clear, depthWrite: !look.clear,
    uniforms: { ...at, base: { value: new Vector4(...look.color, look.opacity) }, map: { value: look.map ?? null }, mapped: { value: look.map !== undefined }, cutoff: { value: look.cutoff }, clear: { value: look.clear } },
  })
/** Its depth alone, for a faded one: the same program, so the same depths, to the bit. */
export const ownDepthMaterial = (at: OwnPlace): RawShaderMaterial =>
  Object.assign(ownMaterial(at, { color: [1, 1, 1], opacity: 1, map: undefined, cutoff: 0, clear: false }), { colorWrite: false })

/** A vehicle's model, in its two colors. */
export const vehicleMaterial = (): RawShaderMaterial =>
  new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: vertex, fragmentShader: fragment, side: DoubleSide, uniforms: { place: { value: new Matrix4() }, turn: { value: new Matrix3() }, base: { value: new Vector4() }, second: { value: new Vector3() } } })
/** the same program and uniforms as its color's: the same depths, to the bit */
export const vehicleDepthMaterial = (of: RawShaderMaterial): RawShaderMaterial =>
  new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: vertex, fragmentShader: fragment, side: DoubleSide, colorWrite: false, uniforms: of.uniforms })
/** An aircraft's body. */
export const bodyMaterial = (): RawShaderMaterial =>
  new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: bodyVertex, fragmentShader: bodyFragment, transparent: true, uniforms: { place: { value: new Matrix4() }, turn: { value: new Matrix3() }, base: { value: new Vector4() } } })
/** The dark edge round an aircraft: its body's back faces, pushed out. */
export const edgeMaterial = (): RawShaderMaterial =>
  new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: edgeVertex, fragmentShader: plainFragment, transparent: true, side: BackSide,
    // a few steps of the depth behind where it is: far off, a thin wing's two sides are one step apart, and its edge would come
    // through the body there, in other places each frame. Steps are small near and large far, as the depth's precision is
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 6,
    uniforms: { place: { value: new Matrix4() }, size: { value: new Vector2() }, edge: { value: 1 }, base: { value: new Vector4() } } })
/** the same program and uniforms as its body's: the same depths, to the bit */
export const bodyDepthMaterial = (of: RawShaderMaterial): RawShaderMaterial =>
  new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: bodyVertex, fragmentShader: bodyFragment, colorWrite: false, uniforms: of.uniforms })
/** A propeller's or a rotor's disc. */
export const discMaterial = (): RawShaderMaterial =>
  new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: plainVertex, fragmentShader: plainFragment, transparent: true, depthWrite: false, side: DoubleSide, uniforms: { place: { value: new Matrix4() }, base: { value: new Vector4() } } })
/** An aircraft's light, or the corners in its place. */
export const glowMaterial = (): RawShaderMaterial =>
  new RawShaderMaterial({
    glslVersion: GLSL3, vertexShader: glowVertex, fragmentShader: glowFragment, transparent: true, depthWrite: false, side: DoubleSide,
    uniforms: { place: { value: new Matrix4() }, size: { value: new Vector2() }, tint: { value: new Vector3() }, strength: { value: 1 }, corners: { value: new Vector3() }, casing: { value: new Vector3() } },
  })
