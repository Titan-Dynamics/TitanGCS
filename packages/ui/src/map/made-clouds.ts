/**
 * The Decorative clouds as the map (atmosphere.ts) and the simulated vehicles' cameras (sitl/camera) both have them, by the
 * maintainer: one layer, made of the cameras' noise, with each cloud over the same place in both. Nothing here needs a window: the
 * cameras are drawn in a worker. With Time of day Off each has its own as before: the map TP's (clouds.ts), a camera these by its own wind.
 */
import { CLOUD_LAYERS } from '@tgcs/core/map3d/clouds.ts'
import { toUtm, zoneFor } from '@tgcs/core/map3d/frame.ts'

/** how high they are over the ground where the vehicle started, and over the vehicle at least, m; and how much of the sky they are */
export const MADE_BASE = 2400, OVER_VEHICLE = 1000, MADE_COVER = 0.42
/** One height for a flight: over the ground under the vehicle they would go up and down with every hill. */
export const madeBase = (home: number, vehicle: number): number => Math.max(home + MADE_BASE, vehicle + OVER_VEHICLE)
/** How much of the sky they are for one who is so far under them: they are gone before the eye comes to them. */
export const madeCover = (under: number): number => MADE_COVER * Math.min(1, Math.max(0, (under - 300) / 500))
/** TP's wind of its lowest clouds, m/s: by the clock, so that all who draw them have them at the same place */
const { windX, windY } = CLOUD_LAYERS[0]!
export const MADE_SPEED = Math.hypot(windX, windY)

/** m of the noise's picture, and its samplings: how much finer each is, and how far it is moved, in pictures */
const SPAN = 14_000, SAMPLINGS = [[1, 0], [3.1, 0.31], [11, 0.57], [0.13, 0.71]] as const
/** Where each sampling is for a place so many meters east and north of where the noise starts, 0..1 each: numbers small enough for a shader. */
export const madeFrom = (east: number, north: number): number[] =>
  SAMPLINGS.flatMap(([finer, moved]) => [east, north].map((v) => { const at = (v / SPAN) * finer + moved; return at - Math.floor(at) }))
/** That for a point `x` and `y` m east and north of which a place is, at a time in s: the clouds stay over the ground and go with the wind. */
export function madeOver(lat: number, lng: number, time: number, x = 0, y = 0): number[] {
  const { e, n } = toUtm(lat, lng, zoneFor(lat, lng))
  return madeFrom(e - windX * time - x, n - windY * time - y)
}

/**
 * The sky they are in, the cameras' and with a Time of day the map's too, by the maintainer. Light is linear: 1 is about a white
 * wall in the sun, and what draws it exposes it.
 */
export const madeSky = `
uniform vec3 u_sun;        // towards the sun: east, north, up
// The light by the time of day (sitl/camera/light.ts), each of what it is in the afternoon: the sun's own, the sky's from overhead
// and by the horizon on the sun's side and the other one's, the clouds', and how much of the sun's disc is seen.
uniform vec3 u_sunlight, u_sky_top, u_sky_toward, u_sky_away, u_cloudlight;
uniform float u_disc;
vec3 skyColor(vec3 d) {
    float up = clamp(d.z, 0.0, 1.0), mu = dot(d, u_sun);
    // deep blue overhead, pale and bright towards the horizon, where the path through the air is long
    vec3 side = mix(u_sky_away, u_sky_toward, smoothstep(-0.7, 1.0, dot(d.xy, u_sun.xy) / max(length(d.xy) * length(u_sun.xy), 1e-4)));
    vec3 c = mix(vec3(0.12, 0.28, 0.66) * u_sky_top, vec3(0.52, 0.68, 0.92) * mix(u_sky_top, side, 0.6), pow(1.0 - up, 3.5));
    c = mix(c, vec3(0.88, 0.91, 0.95) * side, pow(1.0 - up, 12.0) * 0.9);
    // haze scatters sunlight forward: the sky is brighter and warmer round the sun
    float g = max(mu, 0.0);
    c += u_disc * u_sunlight * vec3(1.0, 0.86, 0.66) * (0.16 * pow(g, 3.0) + 0.9 * pow(g, 18.0) + 5.0 * pow(g, 260.0));
    return c * (0.90 + 0.12 * mu * mu);
}
`

/** What draws them, for a shader that has EARTH_R, the Earth's radius in m. Places are in m east and north of what u_cloud_at is for. */
export const madeClouds = `
uniform vec2 u_cloud;      // how high they are (m above sea level), and how much of the sky is cloud
uniform vec2 u_cloud_at[4];
uniform sampler2D u_noise;
float cloudCover(vec2 p) {      // 0..1 over a point of the cloud layer
    if (u_cloud.y <= 0.0) return 0.0;
    vec2 q = p / ${SPAN}.0;
    float shape = texture(u_noise, q + u_cloud_at[0]).r + (texture(u_noise, q * ${SAMPLINGS[1][0]} + u_cloud_at[1]).r - 0.5) * 0.30
                  + (texture(u_noise, q * ${SAMPLINGS[2][0]}.0 + u_cloud_at[2]).g - 0.5) * 0.07;
    float edge = 1.0 - u_cloud.y - (texture(u_noise, q * ${SAMPLINGS[3][0]} + u_cloud_at[3]).a - 0.5) * 0.4;
    return smoothstep(edge, edge + 0.30, shape);
}
// How far a look goes to them. The layer is a shell round the Earth: it comes down to the horizon instead of running on for ever.
float cloudAway(float z, float height) {
    float dz = max(u_cloud.x - height, 1.0);
    return -EARTH_R * z + sqrt(EARTH_R * EARTH_R * z * z + 2.0 * EARTH_R * dz + dz * dz);
}
// Their light from below. mu: how near the look is to the sun, which is towards \`sun\`.
vec3 cloudShine(vec2 at, float cover, float mu, vec3 sun, vec3 light, vec3 sunlight) {
    // Lit from the sun's side: where there is less cloud that way, this part catches the light.
    float lit = clamp(0.55 + (cover - cloudCover(at + sun.xy * 500.0)) * 1.6, 0.0, 1.0);
    float thick = smoothstep(0.1, 1.0, cover);
    vec3 cloud = mix(vec3(0.50, 0.56, 0.66), vec3(1.45, 1.42, 1.36), lit * (1.0 - 0.45 * thick));   // from below: gray bases
    return light * cloud + sunlight * vec3(1.0, 0.9, 0.72) * pow(max(mu, 0.0), 10.0) * (1.0 - thick) * 2.2;   // thin cloud glows against the sun
}
float cloudHaze(float away) { return 1.0 - exp(-away / 50000.0); }
`

/**
 * Sunlight bouncing about inside a lens: a veil round the sun, and rays from it and ghosts strung along the line from it through the
 * middle of the picture. The cameras' and the map's (sun-glare.ts); a camera adds the dirt on its glass.
 */
export const lensFlare = `
float spot(vec2 p, vec2 at, float size, float soft) {
    return 1.0 - smoothstep(size * (1.0 - soft), size, length(p - at));
}
float ring(vec2 p, vec2 at, float size, float width) {
    float d = (length(p - at) - size) / width;
    return exp(-d * d);
}
vec3 veil(vec2 p, vec2 s) {
    float r = length(p - s);
    return vec3(1.0, 0.90, 0.74) * (0.05 / (0.02 + r * r * 5.0) + 0.035 * exp(-r * 1.1));
}
vec3 flare(vec2 p, vec2 s) {
    vec2 d = p - s;
    float r = length(d), a = atan(d.y, d.x);
    float rays = pow(abs(cos(a * 3.0 + 0.6)), 140.0) + 0.35 * pow(abs(cos(a * 3.0 + 2.17)), 60.0);
    vec3 c = vec3(1.0, 0.86, 0.66) * rays * 0.30 * exp(-r * 4.5);
    c += vec3(0.30, 0.50, 1.00) * spot(p, s * -0.32, 0.10, 0.7) * 0.050;
    c += vec3(1.00, 0.55, 0.22) * spot(p, s * -0.55, 0.045, 0.35) * 0.090;
    c += vec3(0.35, 1.00, 0.55) * spot(p, s * -0.83, 0.15, 0.25) * 0.028;
    c += vec3(0.85, 0.45, 1.00) * ring(p, s * -1.25, 0.26, 0.018) * 0.060;
    c += vec3(1.00, 0.80, 0.45) * spot(p, s * 0.42, 0.030, 0.5) * 0.090;
    c += vec3(0.45, 0.75, 1.00) * spot(p, s * 0.16, 0.070, 0.6) * 0.040;
    c += vec3(1.00, 0.35, 0.25) * ring(p, s, 0.42, 0.012) * 0.022 + vec3(0.25, 0.45, 1.00) * ring(p, s, 0.45, 0.014) * 0.020;
    return c;
}
`
