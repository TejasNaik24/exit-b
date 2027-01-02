import { COLORS, LIGHT, PLACE } from "./glsl";

// What everything in the dark building is made of. The alpha of every pixel says how much of it is a lamp: only those glow.

/** Walls, the pieces above doors, and frames. \`position\` goes from 0 to 1 along and up, and from -0.5 to 0.5 across. */
export const boxes = {
  vertex: /* glsl */ `
${PLACE}
in vec4 wall;
in vec3 rise; // Wide, from, to.
in float tint;
out vec3 vAt, vNormal;
out float vTint, vTop;
void main() {
  vec2 dir = normalize(wall.zw - wall.xy + vec2(1e-6, 0.0));
  vec2 side = vec2(-dir.y, dir.x);
  float top = min(rise.z, uHigh);
  float bottom = min(rise.y, top);
  vec2 at = mix(wall.xy, wall.zw, position.x) + side * position.z * rise.x;
  vAt = vec3(at.x, mix(bottom, top, position.y), at.y);
  vec2 flat_ = dir * normal.x + side * normal.z;
  vNormal = vec3(flat_.x, normal.y, flat_.y);
  vTint = tint;
  vTop = top;
  gl_Position = top - bottom < 1e-3 ? vec4(2.0, 2.0, 2.0, 1.0) : see(vAt);
}`,
  fragment: /* glsl */ `
precision highp float;
${LIGHT}
in vec3 vAt, vNormal;
in float vTint, vTop;
out vec4 color;
uniform float uTops;
void main() {
  vec3 normal = normalize(vNormal);
  float paint = mix(0.34, 0.6, vTint);
  // A dark joint where the wall meets the floor, and a skirting above it.
  if (abs(normal.y) < 0.5) {
    float line = fwidth(vAt.y) + 1e-4;
    paint *= mix(1.0, 0.45, (1.0 - smoothstep(0.05 - line, 0.05 + line, vAt.y)) * uInside);
    paint *= mix(1.0, 1.35, (1.0 - smoothstep(0.34 - line, 0.34 + line, vAt.y)) * uInside * (1.0 - vTint));
  }
  vec3 light = lightAt(vAt, normal);
  if (normal.y > 0.5) light = NIGHT * uTops * mix(1.0, 0.0, uInside) + 0.25 * light;
  color = vec4(paint * light + hazeTo(vAt), 0.0);
}`,
};

/** The floor, polished. It reaches far beyond the building and gets lost in the dark. */
export const floor = {
  vertex: /* glsl */ `
${PLACE}
out vec3 vAt;
out vec4 vClip;
void main() {
  vAt = vec3(position.x, 0.0, position.y);
  vClip = gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0);
}`,
  fragment: /* glsl */ `
precision highp float;
${LIGHT}
in vec3 vAt;
in vec4 vClip;
out vec4 color;
uniform sampler2D uBelow, uEdge;
uniform float uPolish;
uniform vec2 uTexel;
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec4 n = fract(sin(vec4(0.0, 1.0, 57.0, 58.0) + dot(i, vec2(1.0, 57.0))) * 43758.5453);
  return mix(mix(n.x, n.y, f.x), mix(n.z, n.w, f.x), f.y);
}
void main() {
  vec2 uv = regionUv(vAt.xz);
  vec2 out_ = abs(uv - 0.5) * 2.0;
  float known = 1.0 - smoothstep(0.9, 1.0, max(out_.x, out_.y));
  float indoors = known * smoothstep(-0.35, 0.35, texture(uEdge, uv).r);
  vec3 light = known > 0.0 ? lightAt(vAt, vec3(0.0, 1.0, 0.0)) : vec3(0.0);
  // Outside, the floor only takes a little of the light that falls through the doors.
  float far = length(uv - 0.5);
  vec3 sum = light * mix(0.05 * known, mix(0.34, 0.15, uInside), indoors);

  vec3 look = normalize(uEye - vAt);
  float flat_ = 1.0 - clamp(look.y, 0.0, 1.0);
  float shine = uPolish * (0.05 + 0.75 * flat_ * flat_ * flat_ * flat_) * mix(0.35, 1.0, indoors);
  vec2 screen = vClip.xy / vClip.w * 0.5 + 0.5;
  float away = distance(uEye, vAt);
  float rough = mix(2.2, 3.2, noise(vAt.xz * 1.7)) - 0.05 * min(away, 30.0);
  vec3 below = vec3(0.0);
  float turn = noise(gl_FragCoord.xy * 0.73) * 6.283;
  for (int i = 0; i < 4; i++) {
    float angle = turn + float(i) * 1.5708;
    below += textureLod(uBelow, screen + vec2(cos(angle), sin(angle) * 2.2) * uTexel * exp2(rough) * 0.55, rough).rgb;
  }
  sum += shine * below * 0.38;
  color = vec4(sum + hazeTo(vAt), 0.0);
}`,
};

/** You only see it from below, so from above you can look into every room. */
export const ceiling = {
  vertex: /* glsl */ `
${PLACE}
out vec3 vAt;
void main() {
  vAt = vec3(position.x, uHigh, position.y);
  gl_Position = uEye.y < uHigh ? see(vAt) : vec4(2.0, 2.0, 2.0, 1.0);
}`,
  fragment: /* glsl */ `
precision highp float;
${LIGHT}
in vec3 vAt;
out vec4 color;
uniform sampler2D uEdge;
void main() {
  if (texture(uEdge, regionUv(vAt.xz)).r < -0.5) discard;
  color = vec4(0.5 * lightAt(vAt, vec3(0.0, -1.0, 0.0)) + hazeTo(vAt), 0.0);
}`,
};

/** The strip of light in the floor. \`walked\` is how far along the route you are. */
export const strip = {
  vertex: /* glsl */ `
${PLACE}
in vec2 side;
in float walked;
in float edge;
out float vWalked, vAside;
out vec3 vAt;
uniform float uHalf;
void main() {
  vec2 at = position.xy + side * edge * uHalf * 1.25;
  vAt = vec3(at.x, 0.015, at.y);
  vWalked = walked;
  vAside = edge * uHalf * 1.25;
  gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0);
}`,
  fragment: /* glsl */ `
precision highp float;
${COLORS}
in float vWalked, vAside;
in vec3 vAt;
out vec4 color;
uniform vec4 uLit;
uniform vec3 uStep;  // The step that is lit, and how much.
uniform float uFlow, uHalf, uPower, uLong, uWay;
float within(vec2 piece) {
  float soft = max(0.02, fwidth(vWalked));
  return piece.y <= piece.x ? 0.0 : clamp((vWalked - piece.x) / soft + 0.5, 0.0, 1.0) * clamp((piece.y - vWalked) / soft + 0.5, 0.0, 1.0);
}
/** The very front of the light is a bit brighter than what's behind it. */
float front(vec2 piece) {
  float open = step(piece.y, uLong - 0.05) * exp(-max(0.0, piece.y - vWalked) * 0.55);
  float close = step(0.05, piece.x) * exp(-max(0.0, vWalked - piece.x) * 0.55);
  return max(open, close);
}
void main() {
  float on = max(within(uLit.xy), within(uLit.zw));
  if (on <= 0.0) discard;
  float aside = abs(vAside) / uHalf;
  float thin = fwidth(aside) + 1e-4;
  // Arrowheads, one after another, on a thin line. Their back is cut in, like the arrow of a compass.
  const float EVERY = 3.4, LONG = 1.5;
  float along = vWalked * uWay - uFlow;
  float soft = fwidth(along) + 1e-4;
  float place = mod(along, EVERY);
  float tip = LONG * (1.0 - aside);
  float notch = 0.42 * (1.0 - aside);
  float head = clamp((place - notch) / soft + 0.5, 0.0, 1.0) * clamp((tip - place) / soft + 0.5, 0.0, 1.0);
  head = mix(head, 0.32 * (1.0 - aside), smoothstep(0.7, 2.2, soft));
  float line = 1.0 - smoothstep(0.13 - 0.5 * thin, 0.13 + 0.5 * thin, aside);
  float shape = max(head, line);
  float far = max(front(uLit.xy), front(uLit.zw));
  float chosen = vWalked > uStep.x && vWalked < uStep.y ? 1.0 : 1.0 - 0.72 * uStep.z;
  vec3 lamp = (GREEN * 2.6 + vec3(0.42)) * (1.0 + 2.2 * far) * chosen * uPower;
  float cover = shape * on;
  color = vec4(lamp * cover, cover);
}`,
};

/** A flat sign with words on it. It can stand in the building or face you. */
export const sign = {
  vertex: /* glsl */ `
${PLACE}
in vec3 middle, right, up;
in vec2 size;
in vec4 words;     // Where its words are in the picture.
in vec2 wordSize;  // And how big, in the sign's own units.
in vec2 state;     // x: how much it's on. y: 0 for a number, 1 for a way out.
out vec2 vAt, vSize, vState;
out vec2 vWord;
out vec4 vBox;
out vec3 vPlace, vNormal;
out vec2 vWordSize;
out float vHigh; // Where its middle is on the screen. 1 is the top edge.
void main() {
  vAt = position.xy * size;
  vSize = size;
  vState = state;
  vBox = words;
  vWordSize = wordSize;
  vec3 at = middle + right * vAt.x + up * vAt.y;
  vPlace = at;
  vNormal = cross(right, up);
  // Read from behind, the words still go from left to right.
  vWord = vec2(dot(vNormal, uEye - middle) < 0.0 ? -vAt.x : vAt.x, -vAt.y) / wordSize + 0.5;
  vec4 held = see(middle);
  vHigh = held.y / max(held.w, 0.001);
  gl_Position = size.x <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : see(at);
}`,
  fragment: /* glsl */ `
precision highp float;
${LIGHT}
in vec2 vAt, vSize, vState, vWord, vWordSize;
in float vHigh;
in vec4 vBox;
in vec3 vPlace, vNormal;
out vec4 color;
uniform sampler2D uText;
uniform float uBlades;
void main() {
  vec2 off = abs(vAt) - 0.5 * vSize;
  float soft = length(vec2(fwidth(vAt.x), fwidth(vAt.y))) * 0.7;
  float round_ = 0.07 * vSize.y;
  vec2 corner = off + round_;
  float shape = length(max(corner, 0.0)) + min(max(corner.x, corner.y), 0.0) - round_;
  float cover = 1.0 - smoothstep(-soft, 0.0, shape);
  if (cover <= 0.0) discard;
  vec2 in_ = step(0.0, vWord) * step(vWord, vec2(1.0));
  float word = in_.x * in_.y * texture(uText, vBox.xy + clamp(vWord, 0.0, 1.0) * vBox.zw).a;
  vec3 normal = normalize(vNormal);
  if (dot(normal, uEye - vPlace) < 0.0) normal = -normal;
  if (vState.y > 0.5) {
    vec3 dead = vec3(0.016, 0.019, 0.022) + word * vec3(0.1, 0.11, 0.12);
    vec3 live = mix(GREEN * 0.34 + vec3(0.0, 0.0, 0.01), vec3(2.5, 3.1, 2.8), word);
    color = vec4(mix(dead, live, vState.x), 1.0);
  } else {
    // Far away there are too many of them to read, so they come out of the dark one after another.
    float near = 1.0 - smoothstep(9.0, 17.0, distance(uEye, vPlace));
    // And right above someone, they'd slide through the words at the top of the page.
    near *= 1.0 - smoothstep(0.74, 0.84, vHigh);
    vec3 panel = 0.05 * lightAt(vPlace, normal) + vec3(0.006, 0.007, 0.009);
    color = vec4(mix(panel, vec3(0.5, 0.55, 0.58), word), 1.0) * uBlades * near;
  }
  color *= cover;
}`,
};

/** The rooms' numbers, lying on the floor. */
export const numbers = {
  vertex: /* glsl */ `
${PLACE}
in vec2 inPicture;
out vec2 vPicture;
out vec3 vAt;
void main() {
  vPicture = inPicture;
  vAt = vec3(position.x, 0.03, position.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0);
}`,
  fragment: /* glsl */ `
precision highp float;
in vec2 vPicture;
in vec3 vAt;
out vec4 color;
uniform sampler2D uText;
uniform float uShown;
void main() {
  float word = texture(uText, vPicture).a * uShown;
  color = vec4(vec3(0.43, 0.48, 0.52) * word, word);
}`,
};

/** You: a small white lamp on the floor, with a ring around it. */
export const you = {
  vertex: /* glsl */ `
${PLACE}
out vec2 vAt;
uniform vec3 uMiddle; // And how big.
void main() {
  vAt = position.xy * 2.4;
  vec2 at = uMiddle.xy + vAt * uMiddle.z;
  gl_Position = projectionMatrix * viewMatrix * vec4(at.x, 0.05, at.y, 1.0);
}`,
  fragment: /* glsl */ `
precision highp float;
in vec2 vAt;
out vec4 color;
uniform float uShown;
void main() {
  float far = length(vAt);
  float soft = fwidth(far);
  float dot_ = 1.0 - smoothstep(1.0 - soft, 1.0, far);
  float ring = smoothstep(1.62 - soft, 1.62, far) * (1.0 - smoothstep(1.92 - soft, 1.92, far));
  // Around it the strip stays dark, so the dot stands out.
  float gap = 1.0 - smoothstep(1.62 - soft, 1.62, far);
  float cover = max(max(dot_, ring), gap * 0.9) * uShown;
  color = vec4(vec3(2.3) * max(dot_, 0.75 * ring) * uShown, cover);
  color.a = cover;
}`,
};

/** What blocks the way, and the light around a way out. Their parts are boxes of their own, in the middle of where they stand. */
export const thing = {
  vertex: /* glsl */ `
${PLACE}
in vec3 middle, extent;
in float lamp;
out vec3 vAt, vNormal, vOwn;
out float vLamp;
uniform vec4 uStand;  // Where, and its angle and size.
uniform float uDrop;
uniform float uGrow;
void main() {
  vec3 own = (middle + position * extent) * uStand.w;
  vOwn = middle + position * extent;
  own.y = own.y * uGrow + uDrop;
  vec2 dir = vec2(cos(uStand.z), sin(uStand.z));
  vec2 side = vec2(-dir.y, dir.x);
  vec2 at = uStand.xy + dir * own.x + side * own.z;
  vAt = vec3(at.x, own.y, at.y);
  vec2 flat_ = dir * normal.x + side * normal.z;
  vNormal = vec3(flat_.x, normal.y, flat_.y);
  vLamp = lamp;
  gl_Position = see(vAt);
}`,
  fragment: /* glsl */ `
precision highp float;
${LIGHT}
in vec3 vAt, vNormal, vOwn;
in float vLamp;
out vec4 color;
uniform vec3 uColor;
uniform float uOn, uStripes;
void main() {
  vec3 normal = normalize(vNormal);
  float across = vOwn.x + vOwn.y * sign(vNormal.z + 0.001);
  float soft = fwidth(across) + 1e-4;
  float stripe = smoothstep(-soft, soft, abs(fract(across * 0.9) - 0.5) / 0.9 - 0.27);
  vec3 body = lightAt(vAt, normal) * mix(vec3(0.3), mix(vec3(0.05), vec3(0.75), stripe), uStripes) + uStripes * stripe * uColor * 0.35 * uOn;
  vec3 lamp = (uColor * 3.4 + vec3(0.22)) * uOn + 0.05 * lightAt(vAt, normal);
  color = vec4(mix(body, lamp, vLamp) + hazeTo(vAt) * (1.0 - vLamp), vLamp * uOn);
}`,
};

/** The steps behind a way out. */
export const stairs = {
  vertex: /* glsl */ `
${PLACE}
in vec2 side;
in float edge;
out vec3 vAt;
void main() {
  vec2 at = position.xy + side * edge * 0.07;
  vAt = vec3(at.x, 0.02, at.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0);
}`,
  fragment: /* glsl */ `
precision highp float;
${LIGHT}
in vec3 vAt;
out vec4 color;
void main() {
  color = vec4(0.5 * lightAt(vAt, vec3(0.0, 1.0, 0.0)) + vec3(0.05), 0.0);
}`,
};

/** The photo the building is made of. */
export const sheet = {
  vertex: /* glsl */ `
in vec3 inPhoto;
out vec2 vUv;
void main() {
  vUv = inPhoto.xy;
  gl_Position = projectionMatrix * viewMatrix * vec4(position.x, 0.01, position.y, 1.0);
}`,
  fragment: /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 color;
uniform sampler2D uPhoto;
uniform float uShown;
void main() {
  color = vec4(pow(texture(uPhoto, vUv).rgb, vec3(2.2)) * uShown, uShown);
  color.a = uShown;
}`,
};
