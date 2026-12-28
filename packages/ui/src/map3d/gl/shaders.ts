/** The 3D map's shaders: TP Rendering/Shaders.cs in GLSL ES 3. */
const head = 'precision highp float;\n'

/**
 * Cloud from a tiling density texture sampled three times: the shape, finer detail, each drifting with the wind, and a much
 * larger weather pattern that moves the coverage. Darker where it is thicker, thinned out with distance and fogged as the terrain is.
 */
export const cloudFragment = `${head}
uniform sampler2D map;
uniform vec2 scale;
uniform vec2 offset;
uniform float detailFactor;
uniform vec2 detailOffset;
uniform float detailWeight;
uniform float weatherFactor;
uniform vec2 weatherOffset;
uniform float weatherStrength;
uniform float coverage;
uniform float softness;
uniform float opacity;
uniform vec2 fade;
uniform vec2 fog;
uniform vec3 fogColor;
in vec3 vPosition;
out vec4 color;
void main() {
  vec2 uv = vPosition.xy * scale;
  float density = mix(texture(map, uv + offset).r, texture(map, uv * detailFactor + detailOffset).r, detailWeight);
  float weather = texture(map, uv * weatherFactor + weatherOffset).r;
  float from = coverage + (0.5 - weather) * 2.0 * weatherStrength;
  float alpha = smoothstep(from, from + softness, density) * opacity * (1.0 - smoothstep(fade.x, fade.y, length(vPosition.xy)));
  if (alpha < 0.004) discard;
  // a little off white, softer over the map (by the maintainer)
  vec3 cloud = mix(vec3(0.92, 0.93, 0.95), vec3(0.64, 0.67, 0.72), smoothstep(from, 1.0, density));
  color = vec4(mix(cloud, fogColor, smoothstep(fog.x, fog.y, length(vPosition))), alpha);
}`
