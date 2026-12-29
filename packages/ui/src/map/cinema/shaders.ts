/**
 * The shaders of the tilted map's look (cinema.ts): the sky as the air scatters the sun's light, the air between the eye and
 * the ground with the clouds' shadows in it, the clouds themselves, and what a camera makes of the light. Everything is in
 * meters east, north and up of the place under the eye, the heights over the sea.
 */
import { AIR } from '@tgcs/core/map3d/sun.ts'
import { cloudMap, radarMap } from '../weather-shaders.ts'

/** how many meters the clouds' pattern is wide, each way and up, before it is the same again */
export const TILE = 12_000
/** the clouds' pattern, each way */
export const NOISE = 128
/** the weather about the eye, each way, and how many meters of it each of the two pictures has from their middle */
export const WEATHER = 512, SPANS = [40_000, 400_000] as const

const f = (v: number): string => (Number.isInteger(v) ? `${v}.` : String(v))
const vec3 = (v: readonly number[]): string => `vec3(${v.map(f).join(',')})`

/** All of the screen, at a depth: what is drawn where the ground is, or where it is not. */
export const fullVertex = `precision highp float;
in vec3 position;
uniform float depth;
out vec2 ndc;
void main() {
  ndc = position.xy;
  gl_Position = vec4(position.xy, depth, 1.);
}`

const air = `
const float PI = 3.14159265, RE = ${f(AIR.earth)}, RA = ${f(AIR.top)}, HR = ${f(AIR.rayleighHeight)}, HM = ${f(AIR.mieHeight)};
const vec3 BR = ${vec3(AIR.rayleigh)}, BO = ${vec3(AIR.ozone)};
`

/**
 * The sky from the eye's height, each way: across, the angle round from the sun's side, 0 to 180 degrees; up, the angle over
 * the horizon, its root, so that most of it is of the sky near the horizon. One scattering of the sun's light by the air and
 * by what is in it, summed along the look (Nishita 1993), and a little for what is scattered again.
 */
export const skyFragment = `precision highp float;
in vec2 ndc;
uniform vec3 sun; // towards it
uniform float eyeAlt, mie;
out vec4 color;
${air}
vec2 hit(vec3 o, vec3 d, float r) {
  float b = dot(o,d), c = dot(o,o)-r*r, disc = b*b-c;
  if (disc < 0.) return vec2(-1.);
  float s = sqrt(disc);
  return vec2(-b-s,-b+s);
}
vec3 thick(vec3 p) {
  float h = max(0.,length(p)-RE);
  return vec3(exp(-h/HR),exp(-h/HM),max(0.,1.-abs(h-${f(AIR.ozoneAt)})/${f(AIR.ozoneWide)}));
}
void main() {
  vec2 uv = ndc*.5+.5;
  float az = uv.x*PI, e = uv.y*uv.y*PI*.5, se = asin(clamp(sun.z,-1.,1.));
  vec3 d = vec3(cos(e)*cos(az),cos(e)*sin(az),sin(e)), s = vec3(cos(se),0.,sin(se));
  vec3 o = vec3(0.,0.,RE+max(eyeAlt,1.));
  float far = hit(o,d,RA).y;
  vec3 sumR = vec3(0.), sumM = vec3(0.), od = vec3(0.);
  float t0 = 0.;
  for (int i = 0; i < 28; i++) {
    // more of them near the eye, where the air is thick
    float k = float(i+1)/28., t1 = far*k*k, ds = t1-t0;
    vec3 p = o+d*(t0+.5*ds);
    t0 = t1;
    vec3 here = thick(p)*ds;
    od += here;
    // in the Earth's shadow
    if (hit(p,s,RE).x > 0.) continue;
    float ls = hit(p,s,RA).y/6.;
    vec3 odl = vec3(0.);
    for (int j = 0; j < 6; j++) odl += thick(p+s*(float(j)+.5)*ls)*ls;
    vec3 att = exp(-(BR*(od.x+odl.x)+mie*1.1*(od.y+odl.y)+BO*(od.z+odl.z)));
    sumR += att*here.x;
    sumM += att*here.y;
  }
  float mu = dot(d,s), g = .76;
  float pr = 3./(16.*PI)*(1.+mu*mu), pm = 3./(8.*PI)*((1.-g*g)*(1.+mu*mu))/((2.+g*g)*pow(1.+g*g-2.*g*mu,1.5));
  color = vec4(16.*(sumR*BR*(pr+.035)+sumM*mie*(pm+.035)),1.);
}`

/** What every picture of the scene has: the look of each of its points, the sky that way, and the light. */
const scene = `
in vec2 ndc;
uniform vec3 ray0, rayX, rayY, eye;
uniform sampler2D skyMap;
uniform vec3 sun, sunColor; // towards the light, the sun's or the moon's, and how much of it there is
uniform vec2 sunAt; // towards the sun itself, round and up, in radians
uniform float night; // 0 by day to 1
${air}
vec3 lookAt(vec2 at) { return normalize(ray0+at.x*rayX+at.y*rayY); }
vec3 skyAt(vec3 d) {
  float e = asin(clamp(d.z,0.,1.));
  float az = abs(mod(atan(d.y,d.x)-sunAt.x+PI,2.*PI)-PI);
  return texture(skyMap,vec2(az/PI,sqrt(e/(PI*.5)))).rgb + night*vec3(.0035,.006,.013)*(1.3-d.z);
}
// the sky as it is seen, and the air before what is far: by day it is brighter than the ground's picture leaves room for, and would be white
uniform float stopped;
vec3 airAt(vec3 d) { return skyAt(d)*stopped; }
// what the sky lights from all round: over the eye, and from the side away from the sun
vec3 skyLight() { return .55*skyAt(vec3(0.,0.,1.)) + .45*skyAt(normalize(vec3(-sun.xy,.35))); }
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
// the sun itself, and the glare about it
vec3 sunSeen(vec3 d) {
  float mu = dot(d,vec3(cos(sunAt.y)*cos(sunAt.x),cos(sunAt.y)*sin(sunAt.x),sin(sunAt.y)));
  return (1.-night)*vec3(1.,.82,.6)*(60.*smoothstep(.99990,.99996,mu) + .6*pow(max(mu,0.),900.));
}
`


/** Where the ground is at a point of the screen, and the air on the way to it. */
const ground = `
uniform sampler2D groundDepth;
uniform vec2 screen; // this picture's pixels
uniform vec4 wRow; // how far into the view a point is: w
uniform vec2 depths; // the depth of a point w into the view is x+y/w
uniform float level; // 1: the map is flat, and the ground the sea's level
uniform vec3 haze; // 1 / meters through which sea level's air dims by e, 1 / meters over which it thins by e, how much the ground is lit anew
// how far into the view the ground is at a point of the screen; none: -1. As weather-shaders.ts reads MapLibre's packing.
float deep(vec2 uv) {
  if (level > .5) { vec3 v = lookAt(uv*2.-1.); return v.z < -1e-4 ? -eye.z/v.z*dot(wRow.xyz,v) : -1.; }
  vec4 kept = round(texture(groundDepth,uv)*255.);
  kept += .5*(step(127.5,kept)+step(128.5,kept));
  float z = dot(kept/256.,vec4(1./16777216.,1./65536.,1./256.,1.));
  return z >= 1. ? -1. : depths.y/(z-depths.x);
}
// how much air lies on the way of so many meters from the eye to a height: it thins upward
float airOn(float far, float z) {
  float a = z*haze.y, b = eye.z*haze.y, up = b-a;
  return far*haze.x*(abs(up) > .001 ? (exp(-a)-exp(-b))/up : exp(-a));
}
`

/** The light as a camera takes it, for the screen. */
const taken = `
uniform float exposure;
uniform vec3 white; // what makes the light of the day white
vec3 taken(vec3 c) {
  c *= exposure*white;
  // What is no brighter than the map's own picture stays as it is: the ground by day is the map's. What is brighter, the clouds
  // and the sky by the sun, goes over into white softly, in its own color until it is very bright.
  float l = max(c.r,max(c.g,c.b)), f = l <= .5 ? l : 1.-.5*exp(-(l-.5)*2.);
  c *= f/max(l,1e-5);
  c = mix(c,vec3(f),.7*smoothstep(1.5,8.,l));
  return pow(clamp(c,0.,1.),vec3(1./2.2));
}
`

/**
 * The scene as it is seen: the map's own picture of the ground, lit by the sun where it is now and seen through the air, and
 * the sky. Drawn twice, where the ground is and where it is not, by the map's own depth: its edges are as fine as the ground's.
 */
export const sceneFragment = `precision highp float;
${scene}
${taken}
${ground}
uniform sampler2D frame, clouds, shade, glow, streak;
uniform vec2 edge; // from where to where the ground goes into the sky, in w
uniform float gain; // how much brighter the clouds are than the ground under them is taken: a map's ground is as it was
uniform float amount, ground; // how much of this there is, and whether this is the ground
out vec4 color;
void main() {
  vec2 uv = gl_FragCoord.xy/screen;
  vec3 d = lookAt(ndc), was = texture(frame,uv).rgb, c;
  vec3 low = normalize(vec3(d.xy,max(d.z,.0)));
  // how much of the haze on the way is in a cloud's shadow, and how much sun the ground there has
  vec4 shaded = texture(shade,uv);
  if (ground > .5) {
    float w = deep(uv), per = dot(wRow.xyz,d);
    float far = w > 0. ? w/per : 2e5;
    vec3 p = eye+d*far;
    // The ground's slope, from its neighbours: what faces the sun is in its light.
    vec2 px = 3./vec2(textureSize(groundDepth,0));
    float wl = deep(uv-vec2(px.x,0.)), wr = deep(uv+vec2(px.x,0.)), wd = deep(uv-vec2(0.,px.y)), wu = deep(uv+vec2(0.,px.y));
    vec3 n = vec3(0.,0.,1.);
    if (w > 0. && min(min(wl,wr),min(wd,wu)) > 0. && max(max(abs(wl-w),abs(wr-w)),max(abs(wd-w),abs(wu-w))) < .1*w) {
      vec3 dl = lookAt(ndc-vec2(2.*px.x,0.)), dr = lookAt(ndc+vec2(2.*px.x,0.)), dd = lookAt(ndc-vec2(0.,2.*px.y)), du = lookAt(ndc+vec2(0.,2.*px.y));
      vec3 a = dr*(wr/dot(wRow.xyz,dr))-dl*(wl/dot(wRow.xyz,dl)), b = du*(wu/dot(wRow.xyz,du))-dd*(wd/dot(wRow.xyz,dd));
      n = normalize(cross(a,b));
      if (n.z < 0.) n = -n;
      // what is far is a few pixels, and what is near a few of the depth's steps: flat
      n = normalize(mix(vec3(0.,0.,1.),n,.8*smoothstep(150.,900.,far)*(1.-smoothstep(15000.,60000.,far))));
    }
    // The picture was taken near noon: its own light is taken as that of a sun high up, and the sun's now put in its place. What
    // stands on the ground, grass and trees and walls, faces a low sun: it lights more than a flat ground would be.
    vec3 around = skyLight();
    around = mix(around,vec3(dot(around,vec3(.2126,.7152,.0722))),mix(.9,.72,smoothstep(.05,.35,sun.z)));
    vec3 lit = mix(sunColor,vec3(dot(sunColor,vec3(.3,.5,.2))),.2)*max(0.,(dot(n,sun)+.45)/1.45)*1.05*mix(.4,1.,shaded.g) + around;
    vec3 lin = pow(was,vec3(2.2));
    c = lin*mix(vec3(mix(.45,1.,shaded.g)),lit,haze.z);
    // Water, by its color in the picture and its lying flat: it has the sky in it, and the sun's glitter.
    float wet = smoothstep(.02,.1,was.b-max(was.r*1.15,was.g))*(1.-smoothstep(.3,.55,dot(was,vec3(.3,.5,.2))))*smoothstep(.985,.999,n.z);
    if (wet > 0.) {
      vec3 back = reflect(d,vec3(0.,0.,1.));
      float mu = max(0.,dot(back,sun));
      c = mix(c,skyAt(back)*.7,wet*(.06+.7*pow(1.-max(-d.z,0.),5.)));
      c += wet*sunColor*shaded.g*(pow(mu,600.)*30.+pow(mu,40.)*.5);
    }
    // the air between: what is far keeps less of its own light, blue first, and has the sky's of that side in its place
    vec3 keep = exp(-airOn(far,p.z)*vec3(.8,1.,1.45));
    vec3 fog = airAt(low);
    c = c*keep + fog*(1.-keep)*(1.-.7*shaded.r);
    c = mix(c,fog*.55+.04,shaded.b*.85);
    // where the map stops drawing the ground it is all sky (fog.ts)
    float down = (eye.z-p.z)/max(far,1.);
    c = mix(c,fog,smoothstep(edge.x,edge.y,w)*(1.-smoothstep(.17,.34,down)));
  } else {
    c = airAt(low)*(1.-.55*shaded.r*(1.-smoothstep(0.,.3,d.z)));
    c = mix(c,airAt(low)*.55+.04,shaded.b*.85*(1.-smoothstep(.02,.35,d.z)));
    // the sun itself, and the stars
    c += sunSeen(d);
    vec2 cell = floor(d.xy/max(.2,d.z+.4)*380.);
    c += night*vec3(.9,.95,1.)*.5*step(.9975,hash(cell))*hash(cell+7.)*smoothstep(0.,.25,d.z);
  }
  vec4 cloud = texture(clouds,uv);
  c = c*(1.-cloud.a)+cloud.rgb*gain;
  // what is very bright spills over, and along the lens
  c += texture(glow,uv).rgb*.55 + texture(streak,uv).rgb*vec3(.35,.5,.95)*.3;
  color = vec4(mix(was,taken(c),amount),1.);
}`

/**
 * What the lens and the film add, over all that is in the picture, the vehicle too: more contrast, cool shadows and warm
 * lights, darker corners and a little grain.
 */
export const lensFragment = `precision highp float;
in vec2 ndc;
uniform sampler2D frame;
uniform vec2 screen;
uniform float amount, warm; // how warm the light is, 0 at noon to 1 as the sun sets
out vec4 color;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
void main() {
  vec2 uv = gl_FragCoord.xy/screen;
  vec3 was = texture(frame,uv).rgb, c = was;
  float l = dot(c,vec3(.2126,.7152,.0722));
  // contrast about the middle
  c = mix(c,c*c*(3.-2.*c),.36);
  // more color, most where there is little of it yet, and more of it as the sun goes down
  float grey = dot(c,vec3(.2126,.7152,.0722)), sat = max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));
  c = mix(vec3(grey),c,1.1+(.16+.1*warm)*(1.-sat));
  // teal in the shadows, amber in the lights
  c += mix(vec3(-.018,.006,.03),vec3(.012,-.014,.06),warm)*(1.-l)*(1.-l) + mix(vec3(.02,.008,-.02),vec3(.075,.005,-.05),warm)*l*l;
  float r = length(ndc*vec2(1.,screen.y/screen.x));
  c *= 1.-.34*smoothstep(.45,1.25,r);
  c += (hash(gl_FragCoord.xy)-.5)*.022;
  color = vec4(mix(was,clamp(c,0.,1.),amount),1.);
}`

/**
 * The clouds' pattern, a slice of it: Perlin's noise with Worley's cells cut into it, which makes it billow, and the cells
 * alone at three finenesses, which wear its edges. All repeat (after Schneider 2015, and Hillaire's tileable volume noise).
 */
const masses = `// Where the masses of cloud stand, over hundreds of kilometers: a noise that is nowhere the same again, as the pattern is.
uniform vec2 origin; // the eye's place, in kilometers
float h21(vec2 p) { p = fract(p*vec2(.1031,.1030)); p += dot(p,p.yx+33.33); return fract((p.x+p.y)*p.y); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(h21(i),h21(i+vec2(1.,0.)),u.x),mix(h21(i+vec2(0.,1.)),h21(i+vec2(1.,1.)),u.x),u.y);
}
float masses(vec2 ndc_, float span_) {
  vec2 p = origin+vec2(ndc_.x,-ndc_.y)*span_*.001;
  return (vn(p/150.)+.5*vn(mat2(.8,-.6,.6,.8)*p/61.+7.3)+.25*vn(mat2(.28,.96,-.96,.28)*p/27.+3.1))/1.75;
}
`

export const noiseFragment = `precision highp float;
in vec2 ndc;
uniform float slice;
out vec4 color;
vec3 hash3(vec3 p, float period) {
  uvec3 q = uvec3(ivec3(mod(p,period)))*uvec3(1597334673u,3812015801u,2798796415u);
  uint n = (q.x^q.y^q.z)*1597334673u;
  return vec3(uvec3(n,n*3812015801u,n*2798796415u))/4294967295.;
}
float grad(vec3 x, float period) {
  vec3 i = floor(x), f = fract(x), u = f*f*f*(f*(f*6.-15.)+10.);
  #define G(o) dot(hash3(i+o,period)*2.-1.,f-o)
  return mix(mix(mix(G(vec3(0,0,0)),G(vec3(1,0,0)),u.x),mix(G(vec3(0,1,0)),G(vec3(1,1,0)),u.x),u.y),
             mix(mix(G(vec3(0,0,1)),G(vec3(1,0,1)),u.x),mix(G(vec3(0,1,1)),G(vec3(1,1,1)),u.x),u.y),u.z);
}
float worley(vec3 x, float period) {
  vec3 i = floor(x), f = fract(x);
  float least = 1.;
  for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++) for (int c = -1; c <= 1; c++) {
    vec3 o = vec3(a,b,c), r = o+hash3(i+o,period)-f;
    least = min(least,dot(r,r));
  }
  return 1.-min(1.,sqrt(least));
}
void main() {
  vec3 p = vec3(ndc*.5+.5,slice);
  float n = 0., amp = 1., freq = 4.;
  for (int i = 0; i < 7; i++) { n += amp*grad(p*freq,freq); freq *= 2.; amp *= .55; }
  n = abs(mix(1.,n,.5)*2.-1.);
  // no cell of fewer than ten points: finer ones would be seen as the pattern's own steps
  vec3 w = vec3(worley(p*3.,3.)*.6+worley(p*6.,6.)*.28+worley(p*12.,12.)*.12,worley(p*5.,5.)*.7+worley(p*10.,10.)*.3,worley(p*8.,8.));
  color = vec4(w.x+n*(1.-w.x),w);
}`

/**
 * How much cloud there is about the eye, and how hard it rains: what the satellites saw and the forecast says (cloud-map.ts),
 * gathered as the map's own clouds are. East is right and south up, as the map's planes are.
 */
export const weatherFragment = `precision highp float;
in vec2 ndc;
uniform float span, raining;
out vec4 color;
${masses}
${radarMap}
${cloudMap}
void main() {
  vec2 p = ndc*span;
  float pixel = 2.*span/${WEATHER}.;
  sizesFor(pixel);
  vec2 cover = coverAt(p,pixel);
  float rain = 0.;
  if (raining > 0.) {
    vec2 heard = measured(p,pixel), at = turned(p*fieldAt.z+fieldAt.xy,worlds.y);
    rain = heard.y >= 1. ? heard.x : mix(texture(cloudField,at).g*inside(at,worlds.y),heard.x,heard.y);
  }
  float some = solid(cover);
  // where it rains there is cloud
  if (raining > 0. && some < .9) some = max(some,.9*smoothstep(.05,2.5,rain));
  // as it was seen: the fields and gaps in it are the volume's own
  color = vec4(pow(clamp((some-.03)/.97,0.,1.),.65),clamp(rain/16.,0.,1.),cover.y,masses(ndc,span));
}`
/** The same without the weather: as much cloud as the Cloud Density setting has, in fields and gaps that stand over the ground. */
export const fairFragment = `precision highp float;
in vec2 ndc;
uniform float span, density;
out vec4 color;
${masses}
void main() {
  // as much as the setting has, everywhere: where they stand is the volume's own, which lies on the ground
  color = vec4(density > .005 ? mix(.3,.95,density) : 0.,0.,.8,masses(ndc,span));
}`

/** The clouds as a volume: where they are, and how thick. */
const volume = `
precision highp sampler3D;
uniform sampler3D noise3;
uniform sampler2D wxNear, wxWide;
uniform vec4 layer; // their base, how thick they are, how much higher rain makes them, and how high the highest of them stand
uniform vec2 grown; // from high up they are as many times higher as keeps them clouds to the eye, and their pattern so many meters wide
uniform vec3 drift; // where the pattern is, in meters: they stand over the ground and go with the wind
const float BEND0 = 1./(2.*6371000.);
// so far out the map is flat, and they with it
#define BEND (BEND0/(grown.x*grown.x))
#define TILE grown.y
float remap(float v, float a, float b, float c, float d) { return c+(v-a)/(b-a)*(d-c); }
// how much cloud, how hard it rains, and how much of the cloud is thick: the picture about the eye, and past it the wide one
vec4 weather(vec2 xy) {
  vec2 q = vec2(xy.x,-xy.y), a = q/(${2 * SPANS[0]}.*grown.x)+.5, b = q/(${2 * SPANS[1]}.*grown.x)+.5, off = abs(a-.5), out_ = abs(b-.5);
  float k = smoothstep(.4,.49,max(off.x,off.y));
  vec4 w = k < 1. ? texture(wxNear,a) : vec4(0.);
  if (k > 0.) w = mix(w,texture(wxWide,b),k);
  return w*(1.-smoothstep(.44,.5,max(out_.x,out_.y)));
}
// how high over the sea a point is: the Earth is round, and far off they come down to the horizon
float over(vec3 p) { return p.z+dot(p.xy-eye.xy,p.xy-eye.xy)*BEND; }
// Worley's cells at every size from 13 km to 80 m, summed, and cut where the sum is over what a height asks: little at the
// middle of a cloud, ever more towards its top, where only the largest cells still stand. Cells cut so are domes on domes,
// which is how a cumulus is. lod: how large what is looked at is, of a point of the pattern, as a power of 2.
float thick(vec3 p, vec4 w, bool fine, float lod) {
  float alt = over(p);
  if (alt <= layer.x || alt >= layer.x+layer.w) return 0.;
  // Where they are is the ground's and the base's: from far out they are drawn higher, and are the clouds they were.
  vec3 q = (vec3(p.xy,(alt-layer.x)/grown.x)+drift)/TILE;
  // The pattern is the same again every TILE: so each size of it is taken twice, turned and of another size, and no two lie
  // on one another's lines. What is so coarse that the pattern is a few points wide is its mean.
  const mat2 A = mat2(.8,-.6,.6,.8), B = mat2(.28,.96,-.96,.28);
  float lb = lod-2.9, big = .5*(textureLod(noise3,vec3(A*q.xy,q.z)/6.+vec3(.21,.43,.11),max(0.,lb)).g+textureLod(noise3,vec3(B*q.xy,q.z)/9.7+vec3(.67,.19,.53),max(0.,lb-.7)).g);
  float mid = .5*(textureLod(noise3,q,max(0.,lod)).g+textureLod(noise3,vec3(B*q.xy,q.z)/1.43+vec3(.31,.77,.09),max(0.,lod-.5)).g);
  big = mix(big,.45,smoothstep(2.5,4.,lb)); mid = mix(mid,.45,smoothstep(2.5,4.,lod));
  // the masses: where there is much cloud it stands high, in towers, and between them it is low or none
  float mass = (w.a-.5)*.6+(big-.45)*.95;
  float h = (alt-layer.x)/((layer.y*mix(.45,1.,smoothstep(.1,.85,w.x))*mix(.6,1.,w.z)+layer.z*w.y)*clamp(1.+mass*1.6+(mid-.45)*3.4,.25,1.6));
  if (h >= 1.) return 0.;
  // in the cells' own spread: as much of the sky is over 0 as under it
  float z = (mass+(mid-.45)*.8)/.165;
  // flat under, and as much of them as there is cloud
  float d = z-(.5-min(w.x+.4*w.y,.95))*3.2-3.*(1.-smoothstep(0.,.12,h))-2.1*h*h-5.*smoothstep(.8,1.,h);
  if (d <= 0.) return 0.;
  // and the small ones, which are their surface
  float wear = .55;
  if (fine) { vec3 e = textureLod(noise3,vec3(A*q.xy,q.z)*7.+vec3(.3,.7,.1),max(0.,lod+2.8)).gba; wear = mix(1.-(e.x*.6+e.y*.4),.55,smoothstep(2.5,4.,lod+2.8));
    // from near, the finest of them: wisps of tens of meters
    if (lod < -1.5) wear -= (textureLod(noise3,vec3(B*q.xy,q.z)*23.+vec3(.13,.59,.37),max(0.,lod+4.5)).g-.45)*.22*smoothstep(-1.5,-3.,lod);
  }
  return clamp((d-(wear-.3)*1.7)*.6,0.,1.);
}
// how much sun comes to a point under the clouds: through the one that is on its way
float sunlit(vec3 p) {
  if (sun.z < .02) return 1.;
  float mid = layer.x+.3*layer.y, alt = over(p);
  if (alt >= mid) return 1.;
  vec3 q = p+sun*((mid-alt)/sun.z);
  q.z = mid-dot(q.xy-eye.xy,q.xy-eye.xy)*BEND;
  vec4 w = weather(q.xy);
  if (w.x < .02) return 1.;
  return 1.-.9*smoothstep(0.,.3,thick(q,w,false,2.));
}
`

/**
 * The clouds, in a coarse picture: the light that comes from them on the way of each look, and how much of what is behind
 * them they hide. Marched from where the look enters them to where it leaves or meets the ground, in steps that grow with the
 * distance; at each the sun's light as it comes through the cloud on its way (after Schneider 2015 and Hillaire 2016). A
 * second picture has the shadows they cast: on the ground, and into the haze before it, which are the sun's rays.
 */
export const cloudFragment = `precision highp float;
${scene}
${ground}
${volume}
uniform vec4 flash; // lightning: where, how far it lights the cloud, and how bright it is
uniform float pixel; // how wide one of this picture's pixels is, of how far it is
const float ICE = 5200.; // how far over the clouds the ice is, in meters
uniform float tick; // which picture this is: each has another grain, and many of them are one without any
layout(location = 0) out vec4 color;
layout(location = 1) out vec4 shadows;
// where a look is as high as that: none, 1e9 and -1e9
vec2 cut(vec3 d, float high) {
  float a = max(dot(d.xy,d.xy)*BEND,1e-11), b = d.z, c = eye.z-high, disc = b*b-4.*a*c;
  if (disc < 0.) return vec2(1e9,-1e9);
  float q = -.5*(b+(b < 0. ? -1. : 1.)*sqrt(disc));
  vec2 t = vec2(q/a,abs(q) > 1e-9 ? c/q : 0.);
  return vec2(min(t.x,t.y),max(t.x,t.y));
}
float hg(float mu, float g) { return (1.-g*g)/(4.*PI*pow(1.+g*g-2.*g*mu,1.5)); }
float phase(float mu, float k) { return mix(hg(mu,-.3*k),hg(mu,.8*k),.7)+.012*k*k*hg(mu,.96*k); }
void main() {
  vec2 uv = gl_FragCoord.xy/screen;
  vec3 d = lookAt(ndc);
  float w = deep(uv), far = w > 0. ? w/dot(wRow.xyz,d) : 1e9, grain = fract(52.9829189*fract(dot(gl_FragCoord.xy+5.588238*tick,vec2(.06711056,.00583715))));
  vec3 fog = airAt(normalize(vec3(d.xy,max(d.z,0.))));

  // the shadows in the haze, to the ground or as far as they are seen, and on the ground
  float reach = min(far,45000.*grown.x), dark = 0., all = 0., t0 = 0., k0 = 1., veil = 0.;
  for (int i = 0; i < 14; i++) {
    float t1 = reach*pow((float(i)+1.)/14.,1.7), t = mix(t0,t1,grain);
    vec3 p = eye+d*t;
    float k1 = exp(-airOn(t1,p.z)), part = k0-k1;
    dark += part*(1.-sunlit(p));
    all += part;
    // rain falls from them: a veil under the cloud
    vec4 wx = weather(p.xy);
    if (wx.y > .01 && over(p) < layer.x+200.*grown.x) veil += (1.-veil)*(1.-exp(-wx.y*(t1-t0)*5e-4/grown.x));
    t0 = t1; k0 = k1;
  }
  // from over the clouds the haze under them is not seen
  shadows = vec4((all > 1e-5 ? dark/all : 0.)*(1.-smoothstep(0.,600.*grown.x,over(eye)-layer.x)),far < 1e8 ? sunlit(eye+d*far) : 1.,veil,0.);

  float top = layer.x+layer.w;
  vec2 high = cut(d,top), low = cut(d,layer.x);
  float from, to, here = over(eye);
  if (here < layer.x) { from = low.y; to = high.y; }
  else if (here > top) { from = high.x; to = low.x > 0. && low.x < 1e8 ? low.x : high.y; }
  else { from = 0.; to = low.x > 0. && low.x < 1e8 ? low.x : high.y; }
  to = min(min(to,far),600000.*grown.x+2.*abs(eye.z));
  vec3 sum = vec3(0.);
  float left = 1., seenAt = 0., seenOf = 0.;
  if (to > from && from >= 0.) {
    float mu = dot(d,sun);
    vec3 up = skyAt(vec3(0.,0.,1.)), side = skyAt(normalize(vec3(-sun.xy,.2)));
    // In long steps until there is cloud, then back a step and on in short ones, until there has been none for a while
    // (Schneider 2015). Both grow with the distance, as what is seen of a cloud does.
    from = max(from,20.*grown.x);
    float through = layer.w/max(abs(d.z),.03), t = from+min(max(120.*grown.x,from*.05),through/12.)*grain;
    bool inside = false;
    int none = 0;
    for (int i = 0; i < 170; i++) {
      if (t >= to || left < .01) break;
      // and no longer than a part of the way through them: from over them that way is short, however far they are
      float short_ = min(max(20.*grown.x,t*.008),through/26.), long_ = min(max(120.*grown.x,t*.05),through/12.);
      vec3 p = eye+d*t;
      vec4 wx = weather(p.xy);
      if (!inside) {
        if (wx.x > .02 && thick(p,wx,false,log2(long_*.3/(TILE/${NOISE}.))) > 0.) { inside = true; none = 0; t = max(from,t-long_); }
        else t += long_*(wx.x > .02 ? 1. : 2.);
        continue;
      }
      float lod = log2(max(t*pixel*1.5,short_*.3)/(TILE/${NOISE}.));
      float den = wx.x > .02 ? thick(p,wx,true,lod) : 0.;
      // where the steps don't reach, they thin out
      den *= 1.-smoothstep(.85,1.,float(i)/170.);
      if (den > 0.) {
        none = 0;
        // the sun's light, through as much cloud as is on its way here
        float on = 0., ls = max(45.*grown.x,short_*.8);
        vec3 q = p;
        for (int j = 0; j < 5; j++) {
          q += sun*ls;
          on += thick(q,wx,false,lod+1.)*ls;
          ls *= 1.9;
        }
        float h = clamp((over(p)-layer.x)/layer.w,0.,1.), tau = on*.075/grown.x;
        // and what of it has been scattered more than once, which goes deeper and less forward
        // what is thin has not yet scattered much light back: edges are grey from the sun's side, bright against it (Schneider's powder)
        float powder = mix(.45+.55*(1.-exp(-den*5.-tau*2.)),1.,smoothstep(-.3,.8,mu));
        vec3 light = sunColor*6.5*powder*(exp(-tau)*phase(mu,1.)+.5*exp(-tau*.4)*phase(mu,.5)+.2*exp(-tau*.16)*phase(mu,.25)+.05*exp(-tau*.04)*phase(mu,.1));
        // the sky's own, more of it over than under, and less of it deep in the cloud
        light += (up*mix(.3,1.,h)+side*.45)*.3*mix(1.,.3,smoothstep(0.,.6,den))*mix(.55,1.,exp(-tau*.25));
        // and from under them the ground's, which the sun and the sky light: their bases are grey, not black
        light += (sunColor*max(sun.z,0.)*.9+up*.9)*.11*(1.-.7*h);
        if (flash.w > 0.) { vec2 off = (p.xy-flash.xy)/flash.z; light += vec3(.8,.85,1.)*flash.w*14.*exp(-dot(off,off)*3.); }
        float sigma = den*.026/grown.x*mix(.7,1.3,h), gone = exp(-sigma*short_), part = left*(1.-gone);
        // the air before it
        float keep = exp(-airOn(t,p.z));
        sum += part*(light*keep+fog*(1.-keep));
        seenAt += part*t; seenOf += part;
        left *= gone;
      } else if (++none > 8) inside = false;
      t += short_;
    }
  }
  // High over them, ice: thin streaks, lit by a sun that has long set for the ground. Behind the clouds from under, before them from over.
  float icy = layer.x+layer.w+ICE*grown.x;
  vec2 ice = cut(d,icy);
  float ti = over(eye) < icy ? ice.y : ice.x;
  if (ti > 0. && ti < min(far,1e8) && ti < 400000.*grown.x) {
    vec3 p = eye+d*ti;
    vec4 wx = weather(p.xy);
    vec2 q = (p.xy+drift.xy*1.6)/TILE;
    const mat2 C = mat2(.6,.8,-.8,.6);
    // long along the wind, in bands
    float lodi = log2(max(ti*pixel*2.,1.)/(TILE/${NOISE}.))-1.;
    float n = textureLod(noise3,vec3(C*q*vec2(.05,.22),.37),max(0.,lodi-2.)).r*.6+textureLod(noise3,vec3(q.yx*vec2(.31,.09)+.4,.71),max(0.,lodi)).r*.4;
    float a = smoothstep(.56,.9,n+(wx.a-.5)*.8)*.5*step(.02,wx.x)*(1.-smoothstep(150000.,400000.,ti/grown.x));
    if (a > 0.) {
      float keep = exp(-airOn(ti,p.z));
      vec3 lit = (sunColor*(2.2+9.*hg(dot(d,sun),.7))+skyAt(vec3(0.,0.,1.))*.5)*keep+fog*(1.-keep);
      if (over(eye) < icy) { sum += left*a*lit; left *= 1.-a; }
      else { sum = a*lit+(1.-a)*sum; left *= 1.-a; }
    }
  }
  color = vec4(sum,1.-left);
  // how far what is seen of them is, in kilometers: where it was in the picture before is found by it
  shadows.a = (seenOf > 1e-4 ? seenAt/seenOf : 60000.*grown.x)*.001;
}`

/**
 * The clouds' two pictures, each laid over those before it: every picture is marched with another grain, and what they
 * have in common is the clouds without it. A point of the clouds is found in the last picture by where it is in the world;
 * what was there is kept as far as it is like what is here now, so that nothing trails behind a cloud that has gone.
 */
export const softFragment = `precision highp float;
in vec2 ndc;
uniform sampler2D clouds, shade, wasClouds, wasShade;
uniform vec3 ray0, rayX, rayY, eye;
uniform mat4 before; // the last picture's view, of this one's places
uniform vec3 moved; // where a place of this picture was in the last one's measure
uniform float kept; // how much of the last picture is kept
layout(location = 0) out vec4 color;
layout(location = 1) out vec4 shadows;
void main() {
  vec2 uv = ndc*.5+.5, px = 1./vec2(textureSize(clouds,0));
  vec4 a = vec4(0.), b = vec4(0.), lo = vec4(1e9), hi = vec4(-1e9), lob = vec4(1e9), hib = vec4(-1e9);
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
    vec2 at = uv+vec2(x,y)*px;
    vec4 c = texture(clouds,at), s = texture(shade,at);
    a += c/9.; b += s/9.;
    lo = min(lo,c); hi = max(hi,c); lob = min(lob,s); hib = max(hib,s);
  }
  vec4 here = texture(clouds,uv), shadeHere = texture(shade,uv);
  float far = shadeHere.a*1000.;
  // the first of them is soft, as one picture alone has to be: the more are kept, the more each is itself
  vec4 now = mix(a,here,.6*kept), nowShade = mix(b,shadeHere,.6*kept);
  vec4 at = before*vec4(eye+normalize(ray0+ndc.x*rayX+ndc.y*rayY)*far+moved,1.);
  vec2 was = at.xy/at.w*.5+.5;
  float k = at.w > 0. && all(greaterThan(was,vec2(0.))) && all(lessThan(was,vec2(1.))) ? kept : 0.;
  color = mix(now,clamp(texture(wasClouds,was),lo,hi),k);
  shadows = mix(nowShade,clamp(texture(wasShade,was),lob,hib),k);
  shadows.a = shadeHere.a;
}`

/** What of the sky and the clouds is brighter than the screen has room for: it is spread about, as a lens does. */
export const glowFragment = `precision highp float;
${scene}
${ground}
uniform sampler2D clouds;
uniform float exposure;
uniform vec3 white;
out vec4 color;
void main() {
  vec2 uv = ndc*.5+.5;
  vec3 d = lookAt(ndc), c = vec3(0.);
  if (deep(uv) < 0.) c = airAt(normalize(vec3(d.xy,max(d.z,0.))))+sunSeen(d);
  vec4 cloud = texture(clouds,uv);
  c = (c*(1.-cloud.a)+cloud.rgb)*exposure*white;
  float l = max(c.r,max(c.g,c.b));
  color = vec4(min(c*max(0.,l-1.1)/max(l,1e-4),vec3(24.)),1.);
}`
export const spreadFragment = `precision highp float;
in vec2 ndc;
uniform sampler2D from;
uniform vec2 wide; // in its pixels
out vec4 color;
void main() {
  vec2 uv = ndc*.5+.5, o = wide/vec2(textureSize(from,0));
  color = .2*texture(from,uv)+.2*(texture(from,uv+o)+texture(from,uv-o)+texture(from,uv+vec2(o.x,-o.y))+texture(from,uv+vec2(-o.x,o.y)));
}`
