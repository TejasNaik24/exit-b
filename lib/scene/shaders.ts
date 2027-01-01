import { ARROW, THIN } from "./look";

// The code that runs on the graphics chip. All colors are plain screen colors, the same as in CSS.
// On the floor, x is right and y is down, like in the photo. In space, the floor's y is z.

const SCREEN = /* glsl */ `
uniform float uScreen; // Height in CSS pixels.
/** How long one CSS pixel is at this depth. */
float pixel(vec4 clip) { return 2.0 * clip.w / (projectionMatrix[1][1] * uScreen); }
`;

/** A clean edge where \`value\` gets to \`end\`, exactly one pixel wide. So everything around it has to be drawn half a pixel bigger. */
const INSIDE = /* glsl */ `
float inside(float value, float end) { return clamp((end - value) / max(1e-5, length(vec2(dFdx(value), dFdy(value)))) + 0.5, 0.0, 1.0); }
`;

const LIGHT = /* glsl */ `
uniform vec4 uRegion;
uniform sampler2D uSky, uSun0, uSun1, uSun2, uSun3;
uniform vec4 uSuns;   // How much light comes from each.
uniform vec2 uShade;  // How dark the sky's and the sun's shade gets.
uniform float uWalls, uDim;
uniform sampler2D uDoor1, uDoor2, uDoor3; // The light that comes in through an exit.
uniform float uDoorLight; // How strong it is.
vec2 regionUv(vec2 at) { return (at - uRegion.xy) / uRegion.zw; }
/** x: how much of the sky is hidden. y: how much of the sun is. */
vec2 shadeAt(vec2 at) {
  vec2 uv = regionUv(at);
  float sun = dot(vec4(texture(uSun0, uv).r, texture(uSun1, uv).r, texture(uSun2, uv).r, texture(uSun3, uv).r), uSuns);
  return vec2(texture(uSky, uv).r, sun) * uWalls;
}
/** How much light gets here through the door of the exit. */
float doorLight(vec2 at) {
  if (uDoorLight == 0.0) return 0.0;
  vec2 uv = regionUv(at);
  vec3 light = vec3(texture(uDoor1, uv).r, texture(uDoor2, uv).r, texture(uDoor3, uv).r);
  return min(1.0, uDoorLight * uWalls * dot(light, uSuns.yzw));
}
vec3 dimmed(vec3 color) { return color * (1.0 - 0.6 * uDim); }
`;

/** One box, drawn once for every wall. \`position\` goes from 0 to 1 along and up, and from -0.5 to 0.5 across. */
const WALL = /* glsl */ `
in vec4 wall;
uniform vec2 uWallSize; // Width and height.
vec2 along() { return normalize(wall.zw - wall.xy + vec2(1e-6, 0.0)); }
vec3 wallPoint(float rise) {
  vec2 dir = along();
  float reach = distance(wall.xy, wall.zw) + uWallSize.x;
  vec2 at = wall.xy + dir * (position.x * reach - 0.5 * uWallSize.x) + vec2(-dir.y, dir.x) * position.z * uWallSize.x;
  return vec3(at.x, position.y * uWallSize.y * rise, at.y);
}
`;

export const photo = {
  vertex: /* glsl */ `
in vec2 pixelAt;
out vec2 vUv, vAt;
uniform vec2 uPhotoSize;
uniform mat3 uToFloor;
uniform float uLift;
void main() {
  vUv = pixelAt / uPhotoSize;
  vec3 at = uToFloor * vec3(pixelAt, 1.0);
  vAt = at.xy / at.z;
  gl_Position = projectionMatrix * viewMatrix * vec4(position.x, -16.0 * uLift * uLift, position.y, 1.0);
}`,
  fragment: /* glsl */ `
in vec2 vUv, vAt;
out vec4 color;
uniform sampler2D uPhoto;
uniform vec2 uSize;
uniform float uLift;
void main() {
  // The map throws a shadow on the photo it comes from.
  vec2 off = abs(vAt - vec2(1.5, 3.0) * uLift - 0.5 * uSize) - 0.5 * uSize;
  float soft = 1.0 + 7.0 * uLift;
  float shadow = 0.4 * uLift * (1.0 - smoothstep(-soft, soft, max(off.x, off.y)));
  color = vec4(texture(uPhoto, vUv).rgb * (1.0 - shadow), 1.0 - smoothstep(0.35, 1.0, uLift));
}`,
};

/** The map. First it's a part of the photo, in the end it's the floor. */
export const sheet = {
  vertex: /* glsl */ `
in vec2 seen;
in vec2 photoUv;
out vec2 vUv, vAt;
uniform float uStraight;
void main() {
  vUv = photoUv;
  vAt = position.xy;
  vec2 at = mix(seen, position.xy, uStraight);
  gl_Position = projectionMatrix * viewMatrix * vec4(at.x, position.z, at.y, 1.0);
}`,
  fragment: /* glsl */ `
in vec2 vUv, vAt;
out vec4 color;
uniform sampler2D uPhoto, uPaper, uEdge;
uniform vec2 uSize;
uniform vec3 uFloor;
uniform float uClean, uPrint, uTrim, uBlack, uSwap;
${LIGHT}
void main() {
  bool outside = any(lessThan(vUv, vec2(0.0))) || any(greaterThan(vUv, vec2(1.0)));
  vec2 off = abs(vAt - 0.5 * uSize) - 0.5 * uSize - 2.0;
  float sheet = 1.0 - smoothstep(0.0, fwidth(vAt.x) * 1.5, max(off.x, off.y));
  float edge = texture(uEdge, regionUv(vAt)).r;
  float soft = fwidth(edge) * 0.75;
  float alpha = mix(sheet, smoothstep(-soft, soft, edge), uTrim);
  // Where the photo ends before the map does, clean paper appears while the rest gets clean.
  if (outside) alpha *= uClean;
  if (alpha < 0.004) discard;

  vec3 raw = texture(uPhoto, vUv).rgb;
  // Printed green would look like a way out, and red like something in the way. So the print is gray.
  float gray = dot(raw, vec3(0.299, 0.587, 0.114));
  float ink = mix(gray, 1.0 - gray, uSwap) / max(texture(uPaper, vUv).r, 0.05);
  ink = clamp((ink - uBlack) / (1.0 - uBlack), 0.0, 1.0);
  ink = mix(1.0, outside ? 1.0 : ink, uPrint);

  vec2 shade = shadeAt(vAt);
  vec3 floorColor = uFloor * ink * (1.0 - uShade.x * shade.x) * (1.0 - uShade.y * shade.y);
  floorColor = mix(floorColor, vec3(ink), doorLight(vAt));
  color = vec4(dimmed(mix(raw, floorColor, uClean)), alpha);
}`,
};

/** The numbers of the rooms. They lie on the floor, and come while the printed ones go. */
export const numbers = {
  vertex: /* glsl */ `
in vec2 seen;
in vec2 inPicture;
out vec2 vUv;
uniform float uStraight;
void main() {
  vUv = inPicture;
  vec2 at = mix(seen, position.xy, uStraight);
  gl_Position = projectionMatrix * viewMatrix * vec4(at.x, position.z, at.y, 1.0);
}`,
  fragment: /* glsl */ `
in vec2 vUv;
out vec4 color;
uniform sampler2D uText;
uniform vec3 uColor;
uniform float uClean, uDim;
void main() { color = vec4(uColor * (1.0 - 0.6 * uDim), texture(uText, vUv).a * uClean); }`,
};

/** The soft shadow of the plate on the page. */
export const ground = {
  vertex: /* glsl */ `
out vec2 vAt;
uniform float uPlate;
void main() {
  vAt = position.xy;
  gl_Position = projectionMatrix * viewMatrix * vec4(position.x, -uPlate, position.y, 1.0);
}`,
  fragment: /* glsl */ `
in vec2 vAt;
out vec4 color;
uniform sampler2D uEdge;
uniform float uTrim, uPlate, uNear;
uniform vec2 uToLight;
uniform vec2 uCast;  // How dark the shadow away from the light is, and how long.
${LIGHT}
void main() {
  float away = -texture(uEdge, regionUv(vAt)).r;
  float reach = 2.0 + 3.0 * uPlate;
  float dark = uNear * pow(1.0 - clamp(away / reach, 0.0, 1.0), 2.0);
  // Looks toward the light. If the building is in the way, it's in its shadow. The further away, the softer.
  float shaded = 0.0;
  for (int i = 1; uCast.x > 0.0 && i <= 20; i++) {
    float far = float(i) / 20.0;
    float inside = texture(uEdge, regionUv(vAt + uToLight * uCast.y * uWalls * far)).r;
    shaded = max(shaded, smoothstep(-0.2 - 1.6 * far, 0.2 + 1.6 * far, inside) * (1.0 - 0.45 * far));
  }
  color = vec4(0.03, 0.06, 0.09, uTrim * max(dark, uCast.x * shaded));
}`,
};

/** The sides of the plate. */
export const rim = {
  vertex: /* glsl */ `
in vec2 outward;
out vec2 vOut;
uniform float uPlate, uTrim;
void main() {
  vOut = outward;
  gl_Position = projectionMatrix * viewMatrix * vec4(position.x, position.y * uPlate * uTrim, position.z, 1.0);
}`,
  fragment: /* glsl */ `
in vec2 vOut;
out vec4 color;
uniform vec3 uFloor;
uniform vec2 uToLight;
${LIGHT}
void main() { color = vec4(dimmed(uFloor * (0.8 + 0.12 * dot(vOut, uToLight))), 1.0); }`,
};

export const walls = {
  vertex: /* glsl */ `
in float delay;
out vec3 vNormal;
out vec3 vAt;
uniform float uWalls;
${WALL}
void main() {
  // They rise one after another, the closest to you first.
  float rise = smoothstep(0.0, 1.0, clamp(uWalls * 1.6 - delay * 0.6, 0.0, 1.0));
  vec3 at = wallPoint(rise);
  vec2 dir = along();
  vNormal = vec3(dir.x * normal.x - dir.y * normal.z, normal.y, dir.y * normal.x + dir.x * normal.z);
  vAt = vec3(at.xz, position.y);
  gl_Position = rise < 0.001 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(at, 1.0);
}`,
  fragment: /* glsl */ `
in vec3 vNormal;
in vec3 vAt;
out vec4 color;
uniform vec3 uWall, uWallTop;
uniform vec2 uToLight;
${LIGHT}
void main() {
  if (vNormal.y > 0.5) { color = vec4(dimmed(uWallTop), 1.0); return; }
  vec2 shade = shadeAt(vAt.xy + vNormal.xz * 0.4) * (1.0 - vAt.z);
  float sunlight = max(dot(vNormal.xz, uToLight), 0.0) * (1.0 - shade.y);
  float light = (0.84 + 0.16 * sunlight) * (1.0 - 0.8 * uShade.x * shade.x) * mix(0.93, 1.0, vAt.z);
  color = vec4(dimmed(mix(uWall * light, vec3(1.0), doorLight(vAt.xy + vNormal.xz * 0.4) * (0.5 + 0.5 * max(dot(vNormal.xz, uToLight), 0.0)))), 1.0);
}`,
};

/** Draws where a wall's shadow falls, seen from above. */
export const cast = {
  vertex: /* glsl */ `
uniform vec4 uRegion;
uniform vec3 uLight;
${WALL}
void main() {
  vec3 at = wallPoint(1.0);
  vec3 toLight = uLight - at;
  vec2 onFloor = at.xz - toLight.xz * (at.y / toLight.y);
  gl_Position = vec4((onFloor - uRegion.xy) / uRegion.zw * 2.0 - 1.0, 0.0, 1.0);
}`,
  fragment: /* glsl */ `
out vec4 color;
uniform vec4 uChannel;
void main() { color = uChannel; }`,
};

/** Light in the hallways. Every knot of them knows how bright it is there. */
export const glow = {
  vertex: /* glsl */ `
in float lit;
out float vLit;
uniform vec4 uRegion;
void main() {
  vLit = lit;
  gl_Position = vec4((position.xy - uRegion.xy) / uRegion.zw * 2.0 - 1.0, 0.0, 1.0);
}`,
  fragment: /* glsl */ `
in float vLit;
out vec4 color;
void main() { color = vec4(vLit); }`,
};

const FULL = /* glsl */ `
out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** Adds four shadows to the others. */
export const add = {
  vertex: FULL,
  fragment: /* glsl */ `
in vec2 vUv;
out vec4 color;
uniform sampler2D uFrom;
uniform float uShare;
void main() { color = vec4(dot(texture(uFrom, vUv), vec4(1.0)) * uShare, 0.0, 0.0, 1.0); }`,
};

/** The light that gets straight here from a door, and what comes around the corners. */
export const both = {
  vertex: FULL,
  fragment: /* glsl */ `
in vec2 vUv;
out vec4 color;
uniform sampler2D uHidden, uGlowing;
uniform vec4 uRegion;
uniform vec2 uFrom; // The door.
uniform vec2 uOut;  // The way someone walks out through it.
uniform float uReach;
void main() {
  vec2 off = vUv * uRegion.zw + uRegion.xy - uFrom;
  float away = length(off) / uReach;
  float glowing = texture(uGlowing, vUv).r;
  // A room across from the door gets less, or it would look like the way out.
  float share = max(step(0.001, glowing), step(0.0, dot(off, uOut)));
  float straight = mix(0.4, 1.0, share) * (1.0 - texture(uHidden, vUv).r) / (1.0 + 4.0 * away * away);
  color = vec4(1.0 - (1.0 - straight) * (1.0 - glowing), 0.0, 0.0, 1.0);
}`,
};

export const blur = {
  vertex: FULL,
  fragment: /* glsl */ `
in vec2 vUv;
out vec4 color;
uniform sampler2D uFrom;
uniform vec2 uStep;
void main() {
  float sum = texture(uFrom, vUv).r * 2.0;
  for (int i = 0; i < 12; i++) {
    float turn = float(i) * 2.399963;
    sum += texture(uFrom, vUv + uStep * sqrt((float(i) + 0.5) / 12.0) * vec2(cos(turn), sin(turn))).r;
  }
  color = vec4(sum / 14.0, 0.0, 0.0, 1.0);
}`,
};

const BAND = /* glsl */ `
in vec2 seen, side, seenSide;
in float walked, edge, strip;
out float vWalked, vEdge, vHalf, vRim;
uniform float uStraight, uHalf, uLeast, uHeight;
uniform float uRim; // An edge on both sides, in pixels.
${SCREEN}
void main() {
  // Each strip lies a hair lower than the one before. So where two cross, only the first one shows.
  vec3 middle = vec3(mix(seen, position.xy, uStraight), uHeight - strip * 0.001).xzy;
  vec2 right = mix(seenSide, side, uStraight);
  float one = pixel(projectionMatrix * viewMatrix * vec4(middle, 1.0));
  vRim = uRim * one;
  vHalf = max(uHalf, 0.5 * uLeast * one) + vRim;
  vWalked = walked;
  vEdge = edge * (vHalf + 0.5 * one) / vHalf; // 1 is the edge. Half a pixel more is drawn, so it can be soft.
  gl_Position = projectionMatrix * viewMatrix * vec4(middle + vec3(right.x, 0.0, right.y) * vEdge * vHalf, 1.0);
}`;

/** The line to an exit. */
export const way = {
  vertex: BAND,
  fragment: /* glsl */ `
in float vWalked, vEdge, vHalf, vRim;
out vec4 color;
uniform vec3 uColor, uRimColor;
uniform vec2 uShown;  // From where to where it's drawn, in floor units.
uniform vec3 uStep;   // From, to, and how much everything else steps back.
uniform float uRoom, uFlow, uOpacity;
${INSIDE}
void main() {
  // It ends in a tip.
  float back = vHalf * abs(vEdge);
  if (vWalked < uShown.x || vWalked > uShown.y - back) discard;
  // While one step stands out, the rest is thin and has no arrows.
  float isWide = mix(1.0, inside(uStep.x - vWalked, 0.0) * inside(vWalked - uStep.y, 0.0), uStep.z);
  float half_ = (vHalf - vRim) * mix(${THIN}, 1.0, isWide) + vRim;
  float alpha = inside(back, half_) * uOpacity;
  // Arrows that run to the exit.
  float arrow = fract((vWalked + back - uFlow) / 6.0);
  vec3 tone = mix(uColor, mix(uColor, vec3(1.0), ${ARROW}), isWide * smoothstep(0.0, 0.05, arrow) * (1.0 - smoothstep(0.17, 0.22, arrow)));
  // From a room to the hallway it's dotted, because there's no hallway.
  if (vWalked < uRoom && fract(vWalked / (3.0 * (vHalf - vRim))) > 0.55) discard;
  // How far it is from here to the outside, at the sides and at the tip.
  float deep = min(half_ - back, 0.7071 * (uShown.y - back - vWalked));
  float isLine = vRim > 0.0 ? inside(-deep, -vRim) : 1.0;
  color = vec4(mix(uRimColor, tone, isLine), alpha);
}`,
};

/** Hallways as Gemini found them, as thin lines. */
export const found = {
  vertex: BAND,
  fragment: /* glsl */ `
in float vEdge, vWalked, vHalf;
out vec4 color;
uniform vec3 uColor;
uniform float uDrawn;
${INSIDE}
void main() { color = vec4(uColor, inside(abs(vEdge), 1.0) * uDrawn); }`,
};

/** Doors like on a plan. The quarter circle appears behind the door's handle while it swings open. */
export const swing = {
  vertex: BAND,
  fragment: /* glsl */ `
in float vEdge, vWalked, vHalf;
out vec4 color;
uniform vec3 uColor;
uniform float uOpen;
${INSIDE}
void main() {
  if (vWalked > uOpen) discard;
  color = vec4(uColor, inside(abs(vEdge), 1.0) * min(1.0, uOpen * 8.0));
}`,
};

/** The wave that looks for the exits. */
export const wave = {
  vertex: BAND,
  fragment: /* glsl */ `
in float vEdge, vWalked, vHalf;
out vec4 color;
uniform vec3 uColor;
uniform float uWave, uGlow;
void main() {
  float behind = uWave - vWalked;
  if (behind < 0.0) discard;
  float front = exp(-behind * 0.35);
  float across = 1.0 - smoothstep(0.55, 1.0, abs(vEdge));
  color = vec4(uColor, uGlow * across * (0.16 + 0.6 * front));
}`,
};

/** What was found on the photo, and you. Ways out are squares, the rest is round. */
export const dots = {
  vertex: /* glsl */ `
in vec4 place;  // Where Gemini saw it, and where it belongs.
in vec3 tint;
in vec2 size;   // Half its width in floor units, and at least this many pixels.
in float you;   // 1 for the dot where you stand. The others belong to the reading.
in float square;
out vec2 vAt;
out vec3 vTint;
out float vAlpha, vSquare;
uniform float uStraight, uDrawn, uYou;
${SCREEN}
void main() {
  vec2 at = mix(place.xy, place.zw, uStraight);
  vec4 clip = projectionMatrix * viewMatrix * vec4(at.x, 0.12, at.y, 1.0);
  float one = pixel(clip);
  float half_ = max(size.x, size.y * one);
  vAt = position.xy * (half_ + 0.5 * one) / half_;
  vTint = tint;
  vAlpha = mix(uDrawn, uYou, you);
  vSquare = square;
  gl_Position = projectionMatrix * viewMatrix * vec4(at.x + vAt.x * half_, 0.12, at.y + vAt.y * half_, 1.0);
}`,
  fragment: /* glsl */ `
in vec2 vAt;
in vec3 vTint;
in float vAlpha, vSquare;
out vec4 color;
${INSIDE}
void main() {
  float away = mix(length(vAt), max(abs(vAt.x), abs(vAt.y)), vSquare);
  color = vec4(mix(vec3(1.0), vTint, inside(away, 0.66)), vAlpha * inside(away, 1.0));
}`,
};

/** Stripes on the floor around what blocks the way. They spread from there to both sides. */
export const zone = {
  vertex: /* glsl */ `
out vec2 vAt;
uniform vec2 uArea;  // How long it is along the hallway, and how wide.
void main() {
  vAt = position.xy * uArea;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(vAt.x, 0.07, vAt.y, 1.0);
}`,
  fragment: /* glsl */ `
in vec2 vAt;
out vec4 color;
uniform vec3 uColor;
uniform vec2 uArea;
uniform float uAmount, uDim;
${INSIDE}
void main() {
  float stripe = abs(fract((vAt.x + vAt.y) / 1.8) - 0.5);
  vec3 tone = mix(vec3(1.0), uColor, inside(stripe, 0.25));
  color = vec4(tone * (1.0 - 0.3 * uDim), inside(abs(vAt.x), 0.5 * uArea.x * uAmount));
}`,
};

/** A plain box: doors of exits, and what blocks the way. */
export const box = {
  vertex: /* glsl */ `
out vec3 vNormal, vAt;
void main() {
  vNormal = mat3(modelMatrix) * normal;
  vAt = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
  fragment: /* glsl */ `
in vec3 vNormal, vAt;
out vec4 color;
uniform vec3 uColor, uStripe;
uniform float uStripes, uDim;
void main() {
  vec3 n = normalize(vNormal);
  float light = n.y > 0.5 ? 1.0 : 0.82 + 0.08 * n.x + 0.06 * n.z;
  float stripe = uStripes > 0.0 ? step(0.5, fract(vAt.x * uStripes + vAt.y)) : 0.0;
  color = vec4(mix(uColor, uStripe, stripe) * light * (1.0 - 0.3 * uDim), 1.0);
}`,
};
