// What several shaders of the night scene share. All light is counted without an upper limit. Only the last step turns it into screen colors.

export const fullscreen = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

export const REGION = /* glsl */ `
uniform vec4 uRegion;
vec2 regionUv(vec2 at) { return (at - uRegion.xy) / uRegion.zw; }
`;

/** The floor's y is z in space. Everything is drawn a second time upside down, for the reflections in the floor. */
export const PLACE = /* glsl */ `
uniform float uMirror; // 1, or -1 for the world below the floor.
uniform float uHigh;   // How high the walls are right now.
uniform vec3 uEye;
vec4 see(vec3 at) { return projectionMatrix * viewMatrix * vec4(at.x, at.y * uMirror, at.z, 1.0); }
`;

/** The only colors there are: the way out, blocked, and white for you. */
export const COLORS = /* glsl */ `
const vec3 GREEN = vec3(0.05, 1.0, 0.4);
const vec3 RED = vec3(1.0, 0.045, 0.02);
const vec3 NIGHT = vec3(0.74, 0.88, 1.0);
`;

/** All the light that gets to a place. */
export const LIGHT = /* glsl */ `
${REGION}
${COLORS}
uniform sampler2D uPlan, uLamps, uLightA, uAimA, uLightB, uAimB;
uniform vec4 uLitA, uLitB; // Two lit pieces of each strip, from where to where.
uniform vec2 uPower;
uniform vec4 uLamp[4];     // Where the four lamps are: two exits, what blocks the way, and you.
uniform vec4 uShine;       // And how bright.
uniform float uInside;     // 0: seen from above. 1: standing in the hallway.
uniform float uAmbient;
uniform vec3 uEye;

float between(vec2 piece, float along, float soft) {
  return piece.y <= piece.x ? 0.0 : smoothstep(-soft, soft, along - piece.x) * smoothstep(-soft, soft, piece.y - along);
}
float stripLight(sampler2D light, sampler2D aim, vec4 lit, vec2 uv, vec3 normal, float high) {
  vec4 known = normal.y > 0.5 ? texture(light, uv) : textureLod(light, uv, 1.6);
  if (known.r < 1e-4) return 0.0;
  float along = known.g / known.r;
  float away = known.b / known.r;
  float soft = 0.5 + 0.8 * away;
  float on = between(lit.xy, along, soft) + between(lit.zw, along, soft);
  if (on <= 0.0) return 0.0;
  // Close to the strip it stays below white, and what falls through a door still shows.
  float amount = pow(known.r, mix(0.68, 0.95, uInside));
  amount /= 1.0 + 0.2 * amount;
  if (normal.y < -0.5) amount = 0.16 * textureLod(light, uv, 4.0).r * away / (away + high);
  else if (normal.y < 0.5) {
    vec2 from = texture(aim, uv).xy / known.r;
    // Light from a whole strip comes from many sides at once. The more sides, the shorter 'from' is.
    amount *= (max(0.0, dot(normal.xz, from)) + 0.55 * (1.0 - length(from)) + 0.04) * mix(0.6, 1.2, smoothstep(0.0, 0.7, high));
    float reach = 0.75 + 0.3 * away;
    amount /= 1.0 + high * high / (reach * reach);
  }
  return amount * on;
}
float lampLight(vec4 lamp, float seen, vec3 at, vec3 normal) {
  vec3 to = lamp.xyz - at;
  float far = dot(to, to);
  float facing = clamp(dot(normal, to / sqrt(far)) * 0.85 + 0.15, 0.0, 1.0);
  return seen * facing * lamp.w / (far + lamp.w);
}
vec3 lightAt(vec3 at, vec3 normal) {
  vec2 uv = regionUv(at.xz + normal.xz * 0.34);
  vec3 sum = GREEN * (uPower.x * stripLight(uLightA, uAimA, uLitA, uv, normal, at.y) + uPower.y * stripLight(uLightB, uAimB, uLitB, uv, normal, at.y));
  vec4 seen = texture(uLamps, uv);
  sum += GREEN * (uShine.x * lampLight(uLamp[0], seen.r, at, normal) + uShine.y * lampLight(uLamp[1], seen.g, at, normal));
  sum += RED * uShine.z * lampLight(uLamp[2], seen.b, at, normal);
  sum += vec3(1.0) * uShine.w * lampLight(uLamp[3], seen.a, at, normal);
  // What's left of the night: from above, and a little from one side, so walls have a light and a dark side.
  float sky = mix(0.35, 1.0, texture(uPlan, uv).g);
  float open = normal.y > 0.5 ? sky : 0.5 * sky + 0.34 * dot(normal, normalize(vec3(-0.75, 0.2, 0.55)));
  return sum + NIGHT * uAmbient * max(0.04, open) * mix(1.0, 0.42, uInside);
}
/** The light of a sign on its way through the air, up to the wall behind it. */
vec3 hazeTo(vec3 at) {
  if (uInside <= 0.0) return vec3(0.0);
  vec3 ray = at - uEye;
  float far = length(ray);
  ray /= far;
  float sum = 0.0;
  for (int i = 0; i < 2; i++) {
    vec3 to = uLamp[i].xyz - uEye;
    float middle = dot(ray, to);
    float off = sqrt(max(0.0, dot(to, to) - middle * middle) + 0.35);
    sum += (i == 0 ? uShine.x : uShine.y) * (atan((far - middle) / off) + atan(middle / off)) / off;
  }
  return GREEN * sum * 0.0042 * uInside;
}
`;
