// The legend and GPU share the same physical breakpoints and data colours.
export const ramps = {
  wind: [[0,.43,.98,1], [7,.04,.94,.72], [14,1,.78,.18], [24,1,.25,.23]],
  rain: [[0,.09,.37,.97], [4,.02,.88,.75], [12,1,.78,.12], [30,.97,.17,.38]],
  temperature: [[-18,.37,.25,.91], [6,.08,.69,.98], [21,1,.73,.16], [40,.96,.15,.23]],
} as const

type Ramp = typeof ramps[keyof typeof ramps]
function palette(name: string, ramp: Ramp): string {
  const lines = ramp.map(([at, r, g, b], i) => {
    const color = `vec3(${r.toFixed(2)},${g.toFixed(2)},${b.toFixed(2)})`
    return i ? `c = mix(c, ${color}, smoothstep(${ramp[i-1]![0]}., ${at}., v));` : `vec3 c = ${color};`
  })
  return `vec3 ${name}(float v) { ${lines.join(' ')} return c; }`
}

// Local coordinates in fractions of the moving patch, with east right and south down.
// Measurements are interpolated separately from the decorative cloud detail.
const common = `precision highp float;
uniform mat4 place;
uniform sampler2D flow, rainMap, ground;
uniform vec3 grid;
uniform vec2 anchor, screen;
uniform float seconds, tilt, lift;
uniform vec4 enabled; // overview amount, cloud, rain, temperature
vec2 uvAt(vec2 p) { return p * grid.z + grid.xy; }
float edge(vec2 p) {
  vec2 d = abs(p);
  return 1.0 - smoothstep(0.35, 0.5, max(d.x,d.y));
}
float surface(vec2 p) { return texture(ground, 0.5 + p * (16.0/17.0)).r; }
`

export const sheetVertex = common + `
in vec3 position;
out vec2 local;
void main() {
  local = position.xy;
  gl_Position = place * vec4(local, surface(local) + lift, 1.0);
}`

// The same shaded volume seen from the map and from below in the 3D sky.
// Shape and detail are generated from the same TP noise texture.
const cloudVolume = `
uniform sampler2D noiseMap;
float threshold(float cover) {
  return .5 + .225 * (sqrt(1.-cover) - sqrt(cover));
}
float cloud(vec2 p) {
  return texture(noiseMap,p).r * .74 + texture(noiseMap,3.0*p).r * .19 + texture(noiseMap,9.0*p).r * .07;
}
vec4 volume(vec2 p, vec2 parallax, float limit) {
  // Integrate through a shallow cloud volume, from its dark base toward
  // the sunlit caps. Only a tilted camera sees the sides of each column.
  float body = 0., lightSum = 0.;
  for (int i=0; i<5; i++) {
    float h = float(i)*.25;
    vec2 q = p + parallax*(.6+h);
    float n = texture(noiseMap,q).r*.76 + texture(noiseMap,3.*q+.035*h).r*.24;
    float d = smoothstep(limit-.07,limit+.08,n-.14*h*h);
    float a = .53*d;
    lightSum = mix(lightSum,.25+.75*h,a);
    body += (1.-body)*a;
  }
  vec2 top = p + parallax*1.25;
  float sun = clamp(lightSum + (cloud(top)-cloud(top-vec2(.013,.017)))*2.4,0.,1.);
  vec3 light = mix(vec3(.29,.38,.55),vec3(1.,.995,.96),sun);
  return vec4(light,body);
}
`

export const skyCloudFragment = `precision highp float;
uniform vec2 scale, offset, fade, fog;
uniform float cover, opacity;
uniform vec3 fogColor;
in vec3 vPosition;
out vec4 color;
${cloudVolume}
void main() {
  vec2 p = vPosition.xy * scale + offset;
  vec2 slope = normalize(vPosition).xy * .055;
  vec4 puff = volume(p, slope, threshold(cover));
  float alpha = puff.a * opacity * (1.-smoothstep(fade.x,fade.y,length(vPosition.xy)));
  if (alpha < .004) discard;
  color = vec4(mix(puff.rgb, fogColor, smoothstep(fog.x,fog.y,length(vPosition))), alpha);
}`

export const sheetFragment = common + `
in vec2 local;
uniform vec2 drift, parallax;
out vec4 color;
${palette('heat', ramps.temperature)}
${palette('precipitation', ramps.rain)}
${cloudVolume}
void main() {
  vec2 uv = uvAt(local);
  vec4 field = texture(flow,uv);
  float rain = texture(rainMap,uv).r * enabled.z;
  float t = field.w;
  // Two degree contours, anti-aliased even on a steeply pitched surface.
  float line = abs(fract(t*.5+.5)-.5);
  float width = fwidth(t);
  float contour = smoothstep(.001,.01,width) * (1.-smoothstep(.0, max(.001,width),line));
  float alpha = enabled.w*(.31+.17*contour);
  vec3 rgb = heat(t) * alpha;
  if (enabled.y > .5 && field.z > .001) {
    vec2 p = (local + anchor) * 2. - drift;
    float limit = threshold(field.z);
    float shadow = smoothstep(limit,limit+.1,cloud(p-vec2(.025,.035)));
    float shade = .17*shadow;
    rgb = mix(rgb,vec3(.035,.08,.16),shade);
    alpha += shade*(1.-alpha);
    vec4 puff = volume(p, parallax, limit);
    float a = enabled.x * puff.a * (.35+.21*puff.g) * smoothstep(0.,.025,field.z);
    rgb = mix(rgb,puff.rgb,a);
    alpha += a*(1.-alpha);
  }
  if (rain > .0) {
    vec3 wet = precipitation(rain);
    float a = .35 * (1.-exp(-.92*rain));
    rgb = mix(rgb,wet,a);
    alpha += a*(1.-alpha);
  }
  color = vec4(rgb/max(alpha,.001),alpha*edge(local));
}`

// One instanced ribbon per trail. Its tail samples the vector field along
// the path. The width stays in screen pixels even as the map tilts.
export const trailVertex = common + `
in vec3 position;
in vec4 seed;
${palette('velocity', ramps.wind)}
out vec4 tint;
out float across;
void main() {
  float tip = position.x + .5;
  across = position.y*2.;
  vec2 start = fract(seed.xy-anchor+.5)-.5;
  vec2 wind = texture(flow,uvAt(start)).xy;
  float speed = length(wind);
  float phase = fract(seed.z + seconds * (.28+.13*seed.w));
  float progress = phase-.5;
  float height;
  float opacity;
  float wide;
  vec3 dir;
  vec2 p;
#ifdef RAIN
  float rate = texture(rainMap,uvAt(start)).r;
  float fall = fract(seed.z + seconds*(1.5+seed.w));
  float f = fall + (tip-1.)*.052;
  dir = vec3(wind*.48,-9.);
  p = start + dir.xy*.008*(f-.5);
  height = (1.-f)*.072 + lift;
  wide = 2.;
  opacity = smoothstep(0.,.12,fall)*(1.-smoothstep(.88,1.,fall)) * smoothstep(.0,.35,rate) * step(seed.w,.28+.1*rate);
  tint = vec4(.55,.86,1.,opacity*.78);
#else
  float dist = (.027+.0065*min(speed,22.)) * (progress+(tip-1.)*.22);
  vec2 mid = start + .5 * dist * wind/max(.01,speed);
  vec2 v = texture(flow,uvAt(mid)).xy;
  dir = vec3(v,.0);
  p = start + dist * v/max(.01,length(v));
  height = lift + tilt*(.003+.024*seed.w);
  wide = 1.1+2.3*tip;
  opacity = smoothstep(.0,.16,phase)*(1.-smoothstep(.76,1.,phase))*smoothstep(.0,.45,speed);
  vec3 hue = velocity(speed);
  tint = vec4(mix(hue,vec3(1.),.6*smoothstep(.87,1.,tip)),opacity);
#endif
  tint.a *= tip*edge(p)*edge(start);
#ifndef RAIN
  // At a grazing angle many rows of trails project onto the same horizon.
  tint.a *= mix(.22,1.,enabled.x);
#endif
  vec4 a = place * vec4(p, surface(p)+height, 1.);
  vec4 b = a + place * vec4(dir*.0001,0.);
  vec2 tangent = (b.xy*a.w-a.xy*b.w)*screen;
  vec2 normal = vec2(-tangent.y,tangent.x)/max(1.e-10,length(tangent));
  tint.a *= smoothstep(.2,1.6,length(tangent)/max(.01,a.w*a.w)*10.);
  a.xy += normal*wide*across*a.w/screen;
  gl_Position = a;
}`

export const trailFragment = `precision highp float;
in vec4 tint;
in float across;
out vec4 color;
void main() {
  float d = abs(across);
  color = vec4(mix(tint.rgb,vec3(.035,.12,.18),smoothstep(.42,.86,d)),tint.a*(1.-smoothstep(.45,1.,d)));
}`
