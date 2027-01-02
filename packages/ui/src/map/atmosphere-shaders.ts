/** The shaders of the map's sky and of its ground's light (atmosphere.ts), in meters east, north and up of the place under the eye, the heights over the sea. */
import { AIR } from '@tgcs/core/map3d/sun.ts'
import { airShader, DIMS } from './air.ts'
import { lensFlare, madeClouds, madeSky } from './made-clouds.ts'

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

/**
 * The sky from the eye's height, each way, in one small picture: across, the angle round from the sun's side, 0 to 180
 * degrees; up, the angle over the horizon, its root, so that most of it is of the sky near the horizon. One scattering of the
 * sun's light by the air and by what is in it, summed along the look (Nishita 1993), and a little for what is scattered again.
 */
export const bakeFragment = `precision highp float;
in vec2 ndc;
uniform vec3 sun; // towards it
uniform float eyeAlt, mie;
out vec4 color;
const float PI = 3.14159265, RE = ${f(AIR.earth)}, RA = ${f(AIR.top)}, HR = ${f(AIR.rayleighHeight)}, HM = ${f(AIR.mieHeight)};
const vec3 BR = ${vec3(AIR.rayleigh)}, BO = ${vec3(AIR.ozone)};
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

/**
 * The sky along a look, as it is on the screen: all of what follows has it, so that the ground goes into the very sky that is over it.
 * By the maintainer there are two: under a high sun that of the picture above, looked at through a blue filter, and under a low one
 * and by night the simulated vehicles' cameras' (made-clouds.ts), which is a real camera's picture of it. `high`: how much of the first.
 */
/** The corners of the cameras' lens are darker: as sitl/camera/renderer.ts has its digital one. */
const corners = `float cornered(vec2 at, float wide) { vec2 q = at*vec2(wide,1.); return 1.-.18*smoothstep(0.,1.,dot(q,q)/(wide*wide+1.)); }
`
const seen = `precision highp float;
in vec2 ndc;
uniform vec3 ray0, rayX, rayY;
uniform sampler2D skyMap;
uniform vec2 sunAt; // towards the sun, round and up, in radians
uniform float above; // 1 looking straight down on the map, 0 at a tilt
uniform float night, stopped, exposure, amount, high, opened; // exposure and opened: how much light each of the two skies lets in
uniform vec3 white, themeTop, themeHorizon; // the white balance, and what the theme makes of the sky
out vec4 color;
const float PI = 3.14159265;
${corners}${madeSky}vec3 lookAt(vec2 at) { return normalize(ray0+at.x*rayX+at.y*rayY); }
vec3 skyAt(vec3 d) {
  d = normalize(vec3(d.xy,max(d.z,0.)));
  // some graphics chips have a little less than 0 for the angle of what is next to level, which has no root
  float e = max(0.,asin(clamp(d.z,0.,1.))), az = abs(mod(atan(d.y,d.x)-sunAt.x+PI,2.*PI)-PI);
  return texture(skyMap,vec2(az/PI,sqrt(e/(PI*.5)))).rgb*stopped;
}
// The same as it is looked at: through a filter that takes red and green the more the higher one looks, for a deep blue overhead,
// and by the horizon a little of the green that the air has there.
vec3 airAt(vec3 d) { return skyAt(d)*mix(vec3(1.04,.94,1.06),vec3(.25,.54,.84),smoothstep(0.,.85,d.z)); }
// The sun itself, where it is: u_sun is the light's, which is never under the horizon, and by night the moon's.
float discAt(vec3 d) { return smoothstep(-.01,0.,d.z)*smoothstep(mix(.999976,.99992,high),mix(.99999,.99997,high),dot(d,vec3(cos(sunAt.y)*cos(sunAt.x),cos(sunAt.y)*sin(sunAt.x),sin(sunAt.y)))); }
// A low one's light: no more than its middle needs to be white, or its soft edge was white too and the sun a disc with an outline.
vec3 discLight(float disc) { return disc*disc*disc*u_disc*u_sunlight*vec3(1.,.94,.82)*15.; }
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
// What film does to a picture: more contrast, more color, most where there is little of it yet, teal shadows and amber lights.
vec3 graded(vec3 c) {
  c = mix(c,c*c*(3.-2.*c),.36);
  float bright = dot(c,vec3(.2126,.7152,.0722)), sat = max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));
  c = mix(vec3(bright),c,1.1+.16*(1.-sat));
  return c+vec3(-.018,.006,.03)*(1.-bright)*(1.-bright)+vec3(.02,.008,-.02)*bright*bright;
}
// what a theme makes of it is \`theme\`; how much of it is air is \`air\`: the ground's own picture is not to be another by day
vec3 shown(vec3 c, vec3 theme, float air) {
  c *= exposure*white;
  // what is bright goes over into white softly, in its own color until it is very bright
  float l = max(c.r,max(c.g,c.b)), k = l <= .5 ? l : 1.-.5*exp(-(l-.5)*2.);
  c *= k/max(l,1e-5);
  c = mix(c,vec3(k),smoothstep(60.,240.,l));
  c = pow(clamp(c,0.,1.),vec3(1./2.2))*theme;
  c = mix(c,graded(c),air);
  // a little grain, or its few shades would show as bands
  return clamp(c+(hash(gl_FragCoord.xy)-.5)/255.,0.,1.);
}
vec3 themeAt(float up) { return mix(themeHorizon,themeTop,smoothstep(0.,.6,up)); }
vec3 taken(vec3 c, float up) { return shown(c,themeAt(up),1.); }
// The other sky's light on the screen: the cameras' sensor (sitl/camera/shaders.ts cameraFragment). No theme colors it: it is to be
// what the camera shows beside it. A map seen from above is no picture through a lens: its corners are as bright as its middle.
vec3 sensed(vec3 c) {
  c = pow(1.-exp(-max(c,0.)*mix(cornered(ndc,length(rayX)/length(rayY)),1.,above)*opened*1.35),vec3(1./2.2));
  c = mix(vec3(dot(c,vec3(.299,.587,.114))),c,1.1);
  return clamp(c+(hash(gl_FragCoord.xy)-.5)/255.,0.,1.);
}
`
/** The Decorative clouds in that sky (made-clouds.ts). */
const clouds = `
const float EARTH_R = ${f(AIR.earth)};
${madeClouds}
uniform float eyeHigh; // above the sea
`
/** The sky where no ground is, with the sun, by night the stars, and the Decorative clouds. */
export const skyFragment = `${seen}${clouds}
void main() {
  vec3 d = lookAt(ndc), level = normalize(vec3(d.xy,0.)), c = vec3(0.);
  float mu = dot(d,u_sun), up = max(d.z,0.), disc = discAt(d), cover = 0., far = 0.;
  vec2 at = vec2(0.);
  if (u_cloud.y > 0.) {
    float t = cloudAway(d.z,eyeHigh);
    at = d.xy*t;
    far = cloudHaze(t);
    cover = cloudCover(at);
  }
  if (high > 0.) {
    vec3 sky = taken(airAt(d)+vec3(1.,.82,.6)*400.*disc,up);
    if (cover > 0.) {
      vec3 cloud = clamp(graded(pow(1.-exp(-cloudShine(at,cover,mu,u_sun,vec3(1.),vec3(1.))*1.6),vec3(1./2.2))),0.,1.);
      sky = mix(sky,mix(cloud,taken(airAt(level),0.),far),cover*(1.-.6*far));
    }
    c += high*sky;
  }
  if (high < 1.) {
    vec3 sky = skyColor(d);
    if (cover > 0.) sky = mix(sky,mix(cloudShine(at,cover,mu,u_sun,u_cloudlight,u_disc*u_sunlight),skyColor(level),far),cover*(1.-.6*far));
    sky += discLight(disc)*(1.-.97*cover);
    sky = sensed(sky);
    if (night > 0.) {
      vec2 cell = floor(d.xy/max(.2,d.z+.4)*380.);
      sky += night*vec3(.9,.95,1.)*.7*step(.9975,hash(cell))*hash(cell+7.)*smoothstep(0.,.25,d.z)*(1.-cover);
    }
    c += (1.-high)*sky;
  }
  color = vec4(c*amount,amount);
}`
/**
 * The light that comes past what stands before the sun (sun-glare.ts), in a small picture: the sun and the bright sky about it, where
 * no ground is, and as much of it as comes through the clouds. The Decorative ones are known; before the weather's the map's picture
 * is no more the sky that was drawn there, and by as much as it differs.
 */
export const sourceFragment = `${seen}${clouds}
uniform sampler2D groundDepth, frame;
uniform float weather; // 1 with the weather's clouds
uniform vec3 sunlight; // the color of its light
void main() {
  vec2 uv = ndc*.5+.5;
  color = vec4(0.,0.,0.,1.);
  if (dot(round(texture(groundDepth,uv)*255.),vec4(1.)) < 1019.) return;
  vec3 d = lookAt(ndc);
  float mu = max(0.,dot(d,vec3(cos(sunAt.y)*cos(sunAt.x),cos(sunAt.y)*sin(sunAt.x),sin(sunAt.y)))), clear = 1.;
  if (weather > 0.) {
    float disc = discAt(d), up = max(d.z,0.);
    vec3 sky = high*taken(airAt(d)+vec3(1.,.82,.6)*400.*disc,up)+(1.-high)*sensed(skyColor(d)+discLight(disc));
    vec3 off = abs(texture(frame,uv).rgb-sky);
    clear = 1.-smoothstep(.03,.4,max(off.r,max(off.g,off.b)));
  } else if (u_cloud.y > 0.) clear = 1.-.97*cloudCover(d.xy*cloudAway(d.z,eyeHigh));
  color.rgb = sunlight*clear*(1.6*smoothstep(.9996,.9999,mu)+.12*pow(mu,60.));
}`
/** That light drawn out from the sun: twice, the second time in the first's steps, which makes STEPS times as many of them. */
export const raysFragment = `precision highp float;
in vec2 ndc;
uniform sampler2D from;
uniform vec2 sun; // where it is on the screen
uniform float reach; // how much of the way to it
out vec4 color;
const float STEPS = 12.;
void main() {
  vec2 uv = ndc*.5+.5, to = (sun*.5+.5-uv)*reach;
  // Nothing is known of what is past the screen's edge: the steps go as far as that. Left out one by one past it, each was a band
  // across the sky with the sun at the edge.
  vec2 edge = (step(0.,to)-uv)/(to+(step(0.,to)*2.-1.)*1e-6);
  float inside = min(1.,min(edge.x,edge.y));
  vec3 sum = vec3(0.);
  for (float i = 0.; i < STEPS; i++) sum += texture(from,uv+to*inside*i/STEPS).rgb;
  color = vec4(sum*inside/STEPS,1.);
}`
/** That light spread about, one way at a time. */
export const spreadFragment = `precision highp float;
in vec2 ndc;
uniform sampler2D from;
uniform vec2 way; // from one sample to the next
out vec4 color;
void main() {
  vec2 uv = ndc*.5+.5;
  vec3 sum = vec3(0.);
  float all = 0.;
  for (float i = -7.; i <= 7.; i++) { float k = exp(-i*i/18.); sum += k*texture(from,uv+way*i).rgb; all += k; }
  color = vec4(sum/all,1.);
}`
/** The rays, the bloom, and what the glass of a lens makes of a bright sun: the cameras' flare (made-clouds.ts). */
export const glareFragment = `precision highp float;
in vec2 ndc;
uniform sampler2D rays, bloom, sky; // sky: the sun and what is before it, as sourceFragment has it
uniform vec3 ray0, rayY;
uniform vec2 sun;
uniform float wide, amount, lens, high; // the screen's width by its height; how much of it all; how much of the sun is in the picture; how high it is, 0 to 1
uniform vec3 sunlight, u_sunlight; // the sun's color, its most 1; and how much light it gives, as the cameras have it
uniform float opened, u_disc;
uniform sampler2D frame; // the map so far
out vec4 color;
${corners}${lensFlare}
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
const float LENS = .625; // half the height of the cameras' picture, as a tangent: a digital one sees 64 degrees
void main() {
  vec2 uv = ndc*.5+.5, p = ndc*vec2(wide,1.), s = sun*vec2(wide,1.);
  vec3 drawn = .7*texture(rays,uv).rgb+.12*texture(bloom,uv).rgb, c = vec3(0.);
  float open = 0.;
  if (lens > 0.) {
    // as much of the sun as comes past the clouds and the hills
    open = clamp(texture(bloom,clamp(sun*.5+.5,.01,.99)).g/max(sunlight.g,.05)*1.6,0.,1.)*lens;
  }
  if (high > 0.) {
    // as bright as a camera has it, and taken as a camera takes it: light over light is then what the screen's own sum of the two comes to
    c = drawn+pow(1.-exp(-sunlight*(sunlight*sunlight*veil(p*.7,s*.7)*1.6+flare(p*.7,s*.7)*5.)*open),vec3(1./1.4));
  }
  if (high < 1.) {
    // Under a low sun it is light in the lens as the cameras have it, and comes to what is there before the sensor takes it: put over
    // the picture that was taken, it had all of the sky orange. So the picture is taken back to light, and taken again with this in
    // it, its colors made stronger last, as there: made so before, the ground stayed greener than the cameras have it.
    vec3 was = texture(frame,uv).rgb;
    const vec3 GRAY = vec3(.299,.587,.114);
    vec3 light = -log(1.-pow(clamp(mix(vec3(dot(was,GRAY)),was,1./1.1),0.,.996),vec3(2.2)))/1.35;
    float off = length(p-s)*.7;
    // How much of the sun's disc is seen, looked for at the sun itself: in the blurred picture it is the less the wider the view is,
    // and half of the light in the lens was missing.
    vec2 near = .005*length(ray0)/length(rayY)*vec2(1./wide,1.);
    float four = texture(sky,clamp((sun+near)*.5+.5,.01,.99)).g+texture(sky,clamp((sun-near)*.5+.5,.01,.99)).g
      +texture(sky,clamp((sun+near*vec2(1.,-1.))*.5+.5,.01,.99)).g+texture(sky,clamp((sun-near*vec2(1.,-1.))*.5+.5,.01,.99)).g;
    float whole = clamp(four*.25/(max(sunlight.g,.05)*1.72)*1.2,0.,1.)*lens;
    // the last is what spills over close round the sun, as the cameras' glow
    light += u_disc*u_sunlight*cornered(ndc,wide)*(7.*opened*(veil(p*LENS,s*LENS)+flare(p*LENS,s*LENS))*whole+.35*drawn+7.5*opened*whole*vec3(1.,.94,.82)*exp(-off*off*960.));
    light = pow(1.-exp(-light*1.35),vec3(1./2.2));
    light = mix(vec3(dot(light,GRAY)),light,1.1);
    // all of the picture, and not what is put over it (sun-glare.ts)
    c = mix(was,mix(light,was+min(c,1.)*(1.-was),high),amount);
    color = vec4(clamp(c+(hash(gl_FragCoord.xy)-.5)/255.,0.,1.),1.);
    return;
  }
  c *= amount;
  color = vec4(clamp(c+(hash(gl_FragCoord.xy)-.5)/255.*step(.002,max(c.r,max(c.g,c.b))),0.,1.),1.);
}`
const deepGround = `// How far into the view the ground is at a point of the screen; none: NONE. Also where it is further than anything is drawn: from
// the vehicle the depth is of centimeters to 300 km, and by the horizon its steps are so long that the last is endlessly far.
// What is rounded up to 1 there is kept as 0, as if it were right at the eye: it was black.
const float NONE = 3e5;
float deep(vec2 uv) {
  // each part is so many 256ths, kept as the nearest 255th (weather-shaders.ts)
  vec4 kept = round(texture(groundDepth,uv)*255.);
  kept += .5*(step(127.5,kept)+step(128.5,kept));
  float z = dot(kept/256.,vec4(1./16777216.,1./65536.,1./256.,1.));
  float near = (z-depths.x)/depths.y;
  return z >= 1. || z < .004 || near*NONE <= 1. ? NONE : 1./near;
}
`
/**
 * The ground: the map's own picture of it lit by the sun where it is now, each slope by how it faces it, and seen through the air. The
 * maintainer's own look of a low sun: the air has the color of the sky behind it, so that a hill goes from orange at its foot to the
 * yellow and green of the sky over it, and it takes the blue of what is far first.
 */
export const groundFragment = `${seen}${clouds}
uniform vec3 eye, sunColor; // sunColor: how much light the sun or the moon gives, by day
uniform float flatLit; // how much of it level ground takes, of what it does in the afternoon
uniform sampler2D groundDepth, frame;
uniform vec4 wRow; // how far into the view a point is: w
uniform vec2 depths, edge; // the depth of a point w into the view is x+y/w; from where to where the ground goes into the sky, in w
uniform float column; // how much air there is straight down
uniform vec2 haze; // 1 / meters through which sea level's air dims by e, 1 / meters over which it thins by e
${deepGround}void main() {
  vec2 uv = ndc*.5+.5;
  vec3 d = lookAt(ndc), was = texture(frame,uv).rgb;
  float w = deep(uv);
  vec2 px = 3./vec2(textureSize(groundDepth,0));
  float wl = deep(uv-vec2(px.x,0.)), wr = deep(uv+vec2(px.x,0.)), wd = deep(uv-vec2(0.,px.y)), wu = deep(uv+vec2(0.,px.y));
  float far = w/dot(wRow.xyz,d);
  // What is too far off for the depth is at the sea's height. Taken for nearer than it is, it was up in thin air: from 200 km on the
  // ground had less haze the further it was, and none by the horizon.
  if (w >= NONE && d.z < 0.) far = max(far,-eye.z/d.z);
  float tall = max(eye.z+d.z*far,-500.);
  // The ground's slope, from its neighbours: what faces the sun is in its light.
  vec3 n = vec3(0.,0.,1.);
  if (far < 60000. && max(max(wl,wr),max(wd,wu)) < NONE && max(max(abs(wl-w),abs(wr-w)),max(abs(wd-w),abs(wu-w))) < .1*w) {
    vec3 dl = lookAt(ndc-vec2(2.*px.x,0.)), dr = lookAt(ndc+vec2(2.*px.x,0.)), dd = lookAt(ndc-vec2(0.,2.*px.y)), du = lookAt(ndc+vec2(0.,2.*px.y));
    n = normalize(cross(dr*(wr/dot(wRow.xyz,dr))-dl*(wl/dot(wRow.xyz,dl)),du*(wu/dot(wRow.xyz,du))-dd*(wd/dot(wRow.xyz,dd))));
    if (n.z < 0.) n = -n;
    // what is far is a few pixels, and what is near a few of the depth's steps: flat
    // Nor is a slope known where a step of the depth is as long as from the one neighbour to the other: from the vehicle, where the
    // depth begins right at the eye, that is soon so, and the ground was speckled.
    float coarse = w*1.2e-7/abs(depths.y)/(4.*px.y*length(rayY));
    n = normalize(mix(vec3(0.,0.,1.),n,.8*smoothstep(150.,900.,far)*(1.-smoothstep(15000.,60000.,far))*(1.-smoothstep(.03,.15,coarse))));
  }
  // the air between: what is far keeps less of its own light, blue first, and has the sky's of that side in its place
  float a = tall*haze.y, b = eye.z*haze.y, up = b-a, air = far*haze.x*(abs(up) > .001 ? (exp(-a)-exp(-b))/up : exp(-a));
  air = mix(air,column,above);
  vec3 keep = exp(-air*${DIMS}), own = pow(was,vec3(2.2)), sum = vec3(0.);
  // where the map stops drawing the ground it is all sky
  float gone = smoothstep(edge.x,edge.y,w)*(1.-smoothstep(.17,.34,-d.z)), airy = mix(1.-keep.g,1.,gone);
  // The sky of that side, and looking down, where all sides meet, that across from the sun's: each side's own went round the
  // place under the eye as a wheel.
  vec3 side = normalize(vec3(d.xy+vec2(1e-5,0.),max(d.z,0.))), across = normalize(vec3(-u_sun.y+1e-4,u_sun.x,0.));
  float down = smoothstep(.9,.99,-d.z);
  // the theme's colors are the air's, as the sky has them, and not the ground's
  vec3 theme = mix(vec3(1.),themeAt(d.z),airy);
  if (high > 0.) {
    // The picture was taken near noon: its own light is taken as that of a sun high up, and the sun's now put in its place. What
    // stands on the ground, grass and trees and walls, faces a low sun: it lights more than a flat ground would be.
    vec3 around = (.55*skyAt(vec3(0.,0.,1.))+.45*skyAt(vec3(-u_sun.xy,.35)))/stopped;
    around = mix(around,vec3(dot(around,vec3(.2126,.7152,.0722))),mix(.9,.72,smoothstep(.05,.35,u_sun.z)));
    vec3 lit = mix(sunColor,vec3(dot(sunColor,vec3(.3,.5,.2))),.2)*max(0.,(dot(n,u_sun)+.45)/1.45)*1.05+around;
    vec3 fog = mix(airAt(side),airAt(across),down);
    sum += high*shown(mix(own*lit*keep+fog*(1.-keep),fog,gone),theme,airy);
  }
  if (high < 1.) {
    // as the cameras light it, and by night never darker than what can be read
    float raised = max(u_sun.z,.3), relief = mix(1.,clamp((dot(n,u_sun)+raised-u_sun.z)/raised,.3,1.6),.6);
    // the clouds are between it and the sun
    float shadow = u_cloud.y > 0. ? 1.-.62*cloudCover(d.xy*far+u_sun.xy*(max(u_cloud.x-tall,0.)/raised)) : 1.;
    vec3 lit = 3.4*(u_sunlight*vec3(1.,.95,.87)*relief*shadow*.8*flatLit+u_sky_top*vec3(.5,.62,.8)*.24), fog = mix(skyColor(side),skyColor(across),down);
    lit *= max(1.,night*.2/opened/max(dot(lit,vec3(.2126,.7152,.0722)),1e-4));
    sum += (1.-high)*sensed(mix(own*lit*keep+fog*(1.-keep),fog,gone));
  }
  color = vec4(sum,1.);
}`
/**
 * The weather's fog and rain before all there is on the map (fog-layer.ts), as the simulated vehicles' cameras have them
 * (sitl/camera/shaders.ts). `sunlit`: in the light of the sky above; else of one color.
 */
export const weatherFogFragment = (sunlit: boolean): string => `${sunlit ? seen : `precision highp float;
in vec2 ndc;
uniform vec3 ray0, rayX, rayY, plain;
out vec4 color;
vec3 lookAt(vec2 at) { return normalize(ray0+at.x*rayX+at.y*rayY); }
`}
uniform vec3 eye;
uniform sampler2D groundDepth;
uniform vec4 wRow;
uniform vec2 depths;
uniform vec4 fog; // 1 / meters through which that of its foot dims by e, 1 / meters over which it thins by e, its foot's height above the sea, and how much of the air it is
uniform float rain; // how much of the light it takes in a meter
${deepGround}${airShader}
void main() {
  vec3 d = lookAt(ndc);
  float w = deep(ndc*.5+.5), far = w/dot(wRow.xyz,d), taken_;
  // before the sky as far as they are deep
  if (w >= NONE && d.z >= 0.) taken_ = (fog.x*exp(-max(eye.z-fog.z,0.)*fog.y)/fog.y+rain*1000.)/max(d.z,.01);
  else {
    if (w >= NONE) far = max(far,-eye.z/d.z);
    taken_ = far*(fog.x*thick(eye.z-fog.z,eye.z+d.z*far-fog.z,fog.y)+rain);
  }
  float a = 1.-exp(-taken_);
${sunlit ? `  // looking down, where all sides meet, the sky across from the sun's: groundFragment
  vec3 side = normalize(vec3(d.xy+vec2(1e-5,0.),0.)), across = normalize(vec3(-u_sun.y+1e-4,u_sun.x,0.)), c = vec3(0.);
  float down = smoothstep(.9,.99,-d.z);
  if (high > 0.) c += high*taken(foggy(mix(airAt(side),airAt(across),down),fog.w),0.);
  if (high < 1.) c += (1.-high)*sensed(foggy(mix(skyColor(side),skyColor(across),down),fog.w));` : `  // fog is all but gray, whatever color the theme's sky is, and never as white as what is written over it
  vec3 c = foggy(plain,fog.w);
  c = mix(c,vec3(dot(c,vec3(.2126,.7152,.0722))),.7*fog.w);
  c *= min(1.,.93/max(c.r,max(c.g,c.b)));`}
  color = vec4(c*a,a);
}`
