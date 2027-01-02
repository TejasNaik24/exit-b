import {
  AddEquation, BufferAttribute, BufferGeometry, Camera, CustomBlending, DataTexture, FloatType, GLSL3, HalfFloatType, type IUniform, LinearFilter,
  LinearMipmapLinearFilter, Mesh, NearestFilter, NoBlending, OneFactor, RedFormat, RGBAFormat, Scene, ShaderMaterial, type Texture, Vector2, Vector4,
  type WebGLRenderer, WebGLRenderTarget,
} from "three";
import type { Box } from "../../floor/building";
import { alongLine } from "../../floor/line";
import type { Line, Rect, XY } from "../../floor/types";
import { fullscreen, REGION } from "./glsl";

// The walls never move, so their light can be worked out once. For every route, each spot of the floor remembers how much light of the strip
// it can see, and how far along the route that light comes from. After that, one number moves the front of the light through the building.

const LONGER_SIDE = 1024; // Pixels.
const EVERY = 0.5; // Floor units between two lamps of the strip.
const AT_ONCE = 8; // Lamps in one drawing. Each one is short, so the page never stops for it.
const LAMPS = 4;

export type Baked = {
  /** r: how much light. g: times how far along. b: times how far away. */
  light: Texture;
  /** Where it comes from. */
  aim: Texture;
};

export type Bake = {
  /** r: how far the next wall is, negative inside of one. g: how much of the sky you see between low walls. */
  plan: Texture;
  /** What the lamps see, one in every channel: two exits, what blocks the way, and you. */
  lamps: Texture;
  routeOf(line: Line): Baked | null;
  /** Each one is a small piece of work. Done one after another, with pictures between them. */
  prepareRoute(line: Line): (() => void)[];
  /** Puts a lamp into one of the four channels. `wide` is how big it is, along `angle`. */
  lamp(channel: number, at: XY, angle: number, wide: number): void;
  again(): void;
  dispose(): void;
};

export function createBake(renderer: WebGLRenderer, boxes: Box[], region: Rect): Bake {
  const scale = LONGER_SIDE / Math.max(region.width, region.height);
  const [width, height] = [Math.round(region.width * scale), Math.round(region.height * scale)];
  const plan = new WebGLRenderTarget(width, height, { format: RGBAFormat, type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
  const lamps = new WebGLRenderTarget(width >> 1, height >> 1, { format: RGBAFormat, type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
  const standing = boxes.filter(({ kind, from }) => kind === "wall" && from === 0);
  const walls = new DataTexture(new Float32Array(standing.flatMap(({ a, b }) => [a.x, a.y, b.x, b.y])), Math.max(1, standing.length), 1, RGBAFormat, FloatType);
  walls.minFilter = walls.magFilter = NearestFilter;
  walls.needsUpdate = true;

  const triangle = new BufferGeometry();
  triangle.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const camera = new Camera();
  const common = { uRegion: { value: new Vector4(region.x, region.y, region.width, region.height) }, uPlan: { value: plan.texture } };
  const make = (fragmentShader: string, uniforms: Record<string, IUniform>, isSum = false) => {
    const material = new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: fullscreen, fragmentShader, uniforms: { ...common, ...uniforms }, depthTest: false, depthWrite: false,
      ...(isSum ? { blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor } : { blending: NoBlending }),
    });
    const mesh = new Mesh(triangle, material);
    mesh.frustumCulled = false;
    return { material, scene: new Scene().add(mesh) };
  };
  const first = make(distances, { uWalls: { value: walls }, uCount: { value: standing.length }, uHalf: { value: (standing[0]?.wide ?? 0.5) / 2 }, uPlan: { value: null } });
  const sky = make(skyView, { uLow: { value: 1.4 }, uPlan: { value: null } });
  const strip = make(route, { uLamp: { value: Array.from({ length: AT_ONCE }, () => new Vector4()) }, uLamps: { value: 0 }, uEvery: { value: EVERY } }, true);
  const one = make(lampView, { uAt: { value: new Vector2() }, uSide: { value: new Vector2() }, uChannel: { value: new Vector4() } }, true);

  const into = (target: WebGLRenderTarget | null, run: () => void) => {
    const [before, auto] = [renderer.getRenderTarget(), renderer.autoClear];
    renderer.autoClear = false;
    renderer.setRenderTarget(target);
    run();
    renderer.setRenderTarget(before);
    renderer.autoClear = auto;
  };

  const drawPlan = () => {
    // The view of the sky needs the distances, so they are drawn twice: once for that, and once together with it.
    const other = new WebGLRenderTarget(width, height, { format: RedFormat, type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
    into(other, () => renderer.render(first.scene, camera));
    sky.material.uniforms.uPlan.value = other.texture;
    into(plan, () => renderer.render(sky.scene, camera));
    other.dispose();
  };
  drawPlan();
  into(lamps, () => renderer.clear());

  const routes = new Map<Line, { target: WebGLRenderTarget; isDone: boolean }>();
  const placed = new Map<number, [XY, number, number]>();

  const prepareRoute = (line: Line) => {
    if (routes.has(line)) return [];
    const target = new WebGLRenderTarget(width, height, { count: 2, format: RGBAFormat, type: HalfFloatType, depthBuffer: false, magFilter: LinearFilter, minFilter: LinearMipmapLinearFilter, generateMipmaps: true });
    const own = { target, isDone: false };
    routes.set(line, own);
    const count = Math.max(2, Math.round(line.length / EVERY));
    const spots = Array.from({ length: count }, (_, i) => {
      const walked = ((i + 0.5) / count) * line.length;
      const { at } = alongLine(line, walked);
      return new Vector4(at.x, at.y, walked, line.length / count);
    });
    // It gets its smaller copies only once, at the end. But the room for them has to be there from the start.
    const jobs = [() => {
      into(target, () => renderer.clear());
      for (const texture of target.textures) texture.generateMipmaps = false;
    }];
    for (let i = 0; i < count; i += AT_ONCE) {
      const some = spots.slice(i, i + AT_ONCE);
      const isLast = i + AT_ONCE >= count;
      jobs.push(() => {
        some.forEach((spot, k) => strip.material.uniforms.uLamp.value[k].copy(spot));
        strip.material.uniforms.uLamps.value = some.length;
        if (isLast) for (const texture of target.textures) texture.generateMipmaps = true;
        into(target, () => renderer.render(strip.scene, camera));
        own.isDone ||= isLast;
      });
    }
    return jobs;
  };

  const lamp = (channel: number, at: XY, angle: number, wide: number) => {
    const known = placed.get(channel);
    if (known && known[0].x === at.x && known[0].y === at.y) return;
    placed.set(channel, [at, angle, wide]);
    const { uAt, uSide, uChannel } = one.material.uniforms;
    uAt.value.set(at.x, at.y);
    uSide.value.set((Math.cos(angle) * wide) / 2, (Math.sin(angle) * wide) / 2);
    const mask = new Vector4().setComponent(channel, 1);
    const gl = renderer.getContext();
    into(lamps, () => {
      // Only this channel gets empty. The other lamps stay.
      renderer.state.buffers.color.setMask(true);
      gl.colorMask(channel === 0, channel === 1, channel === 2, channel === 3);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.colorMask(true, true, true, true);
      uChannel.value.copy(mask);
      renderer.render(one.scene, camera);
    });
  };

  return {
    plan: plan.texture,
    lamps: lamps.texture,
    routeOf(line) {
      const known = routes.get(line);
      return known?.isDone ? { light: known.target.textures[0], aim: known.target.textures[1] } : null;
    },
    prepareRoute,
    lamp,
    again() {
      drawPlan();
      const [lines, lights] = [[...routes.keys()], [...placed]];
      for (const { target } of routes.values()) target.dispose();
      routes.clear();
      placed.clear();
      for (const line of lines) for (const job of prepareRoute(line)) job();
      into(lamps, () => renderer.clear());
      for (const [channel, [at, angle, wide]] of lights) lamp(channel, at, angle, wide);
    },
    dispose() {
      for (const target of [plan, lamps, ...[...routes.values()].map(({ target }) => target)]) target.dispose();
      for (const { material } of [first, sky, strip, one]) material.dispose();
      walls.dispose();
      triangle.dispose();
    },
  };
}

export const LAMP_COUNT = LAMPS;

const distances = /* glsl */ `
precision highp float;
${REGION}
in vec2 vUv;
out vec4 color;
uniform sampler2D uWalls;
uniform int uCount;
uniform float uHalf;
void main() {
  vec2 at = uRegion.xy + vUv * uRegion.zw;
  float nearest = 1e3;
  for (int i = 0; i < uCount; i++) {
    vec4 wall = texelFetch(uWalls, ivec2(i, 0), 0);
    vec2 dir = wall.zw - wall.xy;
    float reach = max(1e-4, length(dir));
    dir /= reach;
    vec2 from = at - 0.5 * (wall.xy + wall.zw);
    vec2 off = abs(vec2(dot(from, dir), dot(from, vec2(-dir.y, dir.x)))) - vec2(0.5 * reach, uHalf);
    nearest = min(nearest, length(max(off, 0.0)) + min(max(off.x, off.y), 0.0));
  }
  color = vec4(nearest, 0.0, 0.0, 1.0);
}`;

const SEES = /* glsl */ `
uniform sampler2D uPlan;
float wallAt(vec2 at) { return texture(uPlan, regionUv(at)).r; }
/** A spot inside of a wall takes the light of the floor next to it. So no dark line grows along the walls. */
vec2 outside(vec2 at) {
  for (int i = 0; i < 3; i++) {
    float off = wallAt(at);
    if (off > 0.1) break;
    vec2 e = vec2(0.12, 0.0);
    vec2 away = vec2(wallAt(at + e.xy) - wallAt(at - e.xy), wallAt(at + e.yx) - wallAt(at - e.yx));
    at += normalize(away + 1e-5) * (0.14 - off);
  }
  return at;
}
/** 1 where nothing stands between two places. Close to a corner it gets softer with the distance behind it. */
float sees(vec2 from, vec2 to) {
  vec2 dir = to - from;
  float far = length(dir);
  dir /= max(far, 1e-4);
  float along = 0.06, open = 1.0;
  for (int i = 0; i < 40; i++) {
    if (along >= far) break;
    float off = wallAt(from + dir * along);
    if (off < 0.01) return 0.0;
    open = min(open, off * 12.0 / (0.4 + along));
    along += max(0.09, off);
  }
  return smoothstep(0.0, 1.0, open);
}
float random(vec2 at) { return fract(sin(dot(at, vec2(12.9898, 78.233))) * 43758.5453); }
`;

const skyView = /* glsl */ `
precision highp float;
${REGION}
in vec2 vUv;
out vec4 color;
uniform float uLow;
${SEES}
void main() {
  vec2 at = uRegion.xy + vUv * uRegion.zw;
  float own = wallAt(at);
  vec2 from = outside(at);
  float open = 0.0;
  for (int k = 0; k < 20; k++) {
    float angle = (float(k) + 0.5) * 0.314159;
    vec2 dir = vec2(cos(angle), sin(angle));
    float along = 0.1, hidden = 0.0;
    for (int i = 0; i < 14; i++) {
      float off = wallAt(from + dir * along);
      if (off < 0.03) { hidden = uLow * uLow / (uLow * uLow + along * along); break; }
      along += max(0.1, off);
      if (along > 9.0) break;
    }
    open += 1.0 - hidden;
  }
  color = vec4(own, open / 20.0, 0.0, 1.0);
}`;

const route = /* glsl */ `
precision highp float;
${REGION}
in vec2 vUv;
layout(location = 0) out vec4 light;
layout(location = 1) out vec4 aim;
uniform vec4 uLamp[${AT_ONCE}]; // Where, how far along, and for how much of the strip it stands.
uniform int uLamps;
uniform float uEvery;
${SEES}
const float REACH = 26.0;
void main() {
  vec2 at = outside(uRegion.xy + vUv * uRegion.zw);
  light = aim = vec4(0.0);
  for (int i = 0; i < uLamps; i++) {
    vec4 lamp = uLamp[i];
    vec2 to = lamp.xy + (vec2(random(at + lamp.z), random(at.yx - lamp.z)) - 0.5) * uEvery;
    vec2 dir = to - at;
    float far = length(dir);
    if (far > REACH) continue;
    float cut = 1.0 - (far * far) / (REACH * REACH);
    float amount = lamp.w * cut * cut / (far * far + 0.6);
    if (amount < 2e-4) continue;
    amount *= sees(at, to);
    light += amount * vec4(1.0, lamp.z, far, 0.0);
    aim += amount * vec4(dir / max(far, 1e-3), 0.0, 0.0);
  }
}`;

const lampView = /* glsl */ `
precision highp float;
${REGION}
in vec2 vUv;
out vec4 color;
uniform vec2 uAt, uSide;
uniform vec4 uChannel;
${SEES}
void main() {
  vec2 at = outside(uRegion.xy + vUv * uRegion.zw);
  float seen = 0.0;
  for (int i = 0; i < 10; i++) seen += sees(at, uAt + uSide * ((float(i) + random(at + float(i))) / 5.0 - 1.0));
  color = uChannel * seen / 10.0;
}`;
