import {
  AddEquation, BufferAttribute, type BufferGeometry, BufferGeometry as Geometry, Camera, CustomBlending, DoubleSide, GLSL3,
  type IUniform, LinearFilter, MaxEquation, Mesh, NoBlending, OneFactor, RedFormat, RGBAFormat, Scene, ShaderMaterial, Vector2,
  Vector3, Vector4, type WebGLRenderer, WebGLRenderTarget,
} from "three";
import type { FloorExit, Rect, XY, XYZ } from "../floor/types";
import { add, blur, cast } from "./shaders";

// Draws where the walls' shadows fall, once, into small pictures. After that, light costs next to nothing,
// has no grain and looks the same on every device.

const LONGER_SIDE = 1024; // Pixels.
// 255 divided by these gives a whole number, so adding up the samples loses nothing.
const SKY_SAMPLES = 51;
const SUN_SAMPLES = 15;
const EXITS = 3; // That many exits can have their light ready at the same time.
const OUTSIDE = 45; // Floor units. How far behind an exit its light stands.
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

export type Daylight = {
  /** Says how much light comes in through each exit. The rest comes from the top left. */
  set(light: Record<string, number>): void;
  /** The pictures are gone after the graphics chip was taken away. This draws them again. */
  again(): void;
  dispose(): void;
};

type Shared = Record<string, IUniform>;

export function createDaylight(renderer: WebGLRenderer, shared: Shared, walls: BufferGeometry, exits: FloorExit[], region: Rect, sunHeight: number): Daylight {
  const scale = LONGER_SIDE / Math.max(region.width, region.height);
  const [width, height] = [Math.round(region.width * scale), Math.round(region.height * scale)];
  const picture = (format: typeof RedFormat | typeof RGBAFormat) =>
    new WebGLRenderTarget(width, height, { format, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
  const [four, sum, sky, ...suns] = [RGBAFormat, RedFormat, ...Array.from({ length: EXITS + 2 }, () => RedFormat)].map(picture);
  /** Whose light is in which picture. The first one is the light from nowhere special. */
  const owners: (string | null)[] = suns.map(() => null);

  const material = (code: { vertex: string; fragment: string }, uniforms: Shared, blending: object) =>
    new ShaderMaterial({ glslVersion: GLSL3, vertexShader: code.vertex, fragmentShader: code.fragment, uniforms, depthTest: false, depthWrite: false, ...blending });
  const sumUp = { blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor };
  const materials = {
    cast: material(cast, { ...shared, uLight: { value: new Vector3() }, uChannel: { value: new Vector4() } }, { ...sumUp, blendEquation: MaxEquation, side: DoubleSide }),
    add: material(add, { uFrom: { value: four.texture }, uShare: { value: 0 } }, { ...sumUp, blendEquation: AddEquation }),
    blur: material(blur, { uFrom: { value: sum.texture }, uStep: { value: new Vector2() } }, { blending: NoBlending }),
  };
  const everything = new Geometry();
  everything.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const camera = new Camera();
  const scenes = {
    cast: new Scene().add(new Mesh(walls, materials.cast)),
    add: new Scene().add(new Mesh(everything, materials.add)),
    blur: new Scene().add(new Mesh(everything, materials.blur)),
  };
  for (const scene of Object.values(scenes)) scene.children[0].frustumCulled = false;

  function draw(into: WebGLRenderTarget, lights: XYZ[], softness: number) {
    renderer.setRenderTarget(sum);
    renderer.clear();
    materials.add.uniforms.uShare.value = 1 / lights.length;
    for (let i = 0; i < lights.length; i += 4) {
      renderer.setRenderTarget(four);
      renderer.clear();
      lights.slice(i, i + 4).forEach((light, channel) => {
        materials.cast.uniforms.uLight.value.set(...light);
        materials.cast.uniforms.uChannel.value.set(0, 0, 0, 0).setComponent(channel, 1);
        renderer.render(scenes.cast, camera);
      });
      renderer.setRenderTarget(sum);
      renderer.render(scenes.add, camera);
    }
    materials.blur.uniforms.uStep.value.set(softness / region.width, softness / region.height);
    renderer.setRenderTarget(into);
    renderer.render(scenes.blur, camera);
    renderer.setRenderTarget(null);
  }

  const middle = { x: region.x + region.width / 2, y: region.y + region.height / 2 };
  const lights = new Map(exits.map(({ id, at, angle }) => [id, { x: at.x + Math.cos(angle) * OUTSIDE, y: at.y + Math.sin(angle) * OUTSIDE }]));
  const topLeft = { x: middle.x - 300, y: middle.y - 400 };
  const from = (id: string | null) => (id === null ? topLeft : (lights.get(id) ?? topLeft));

  /** The sun is a disc, so shadows get softer the longer they are. */
  function sunAt({ x, y }: XY): XYZ[] {
    const away = Math.hypot(x - middle.x, y - middle.y);
    const high = away * Math.tan(sunHeight);
    return Array.from({ length: SUN_SAMPLES }, (_, i) => {
      const size = Math.hypot(away, high) * 0.11 * Math.sqrt((i + 0.5) / SUN_SAMPLES);
      const [aside, up] = [Math.cos(i * GOLDEN) * size, Math.sin(i * GOLDEN) * size];
      return [x - ((y - middle.y) / away) * aside, high + up, y + ((x - middle.x) / away) * aside];
    });
  }

  function drawSky() {
    const far = 4000;
    const samples = Array.from({ length: SKY_SAMPLES }, (_, i): XYZ => {
      const share = (i + 0.5) / SKY_SAMPLES;
      const aside = Math.sqrt(share) * far;
      return [middle.x + Math.cos(i * GOLDEN) * aside, Math.sqrt(1 - share) * far, middle.y + Math.sin(i * GOLDEN) * aside];
    });
    draw(sky, samples, 0.45);
  }
  const drawSun = (slot: number) => draw(suns[slot], sunAt(from(owners[slot])), 0.3);

  const all = () => {
    drawSky();
    suns.forEach((_, slot) => {
      if (slot === 0 || owners[slot] !== null) drawSun(slot);
    });
  };
  all();
  shared.uSky.value = sky.texture;
  suns.forEach(({ texture }, slot) => (shared[`uSun${slot}`].value = texture));

  return {
    set(light) {
      const shares = Object.entries(light).filter(([id, share]) => share > 0 && lights.has(id)).sort((p, q) => q[1] - p[1]).slice(0, EXITS);
      const wanted = shares.map(([id]) => id);
      const amounts = [1, 0, 0, 0];
      const toward = new Vector2();
      const shine = (id: string | null, share: number) => {
        const { x, y } = from(id);
        toward.add(new Vector2(x - middle.x, y - middle.y).normalize().multiplyScalar(share));
      };
      for (const [id, share] of shares) {
        let slot = owners.indexOf(id);
        if (slot < 0) {
          slot = owners.findIndex((owner, i) => i > 0 && (owner === null || !wanted.includes(owner)));
          owners[slot] = id;
          drawSun(slot);
        }
        amounts[slot] = share;
        amounts[0] -= share;
        shine(id, share);
      }
      amounts[0] = Math.max(0, amounts[0]);
      shine(null, amounts[0]);
      shared.uSuns.value.set(...(amounts as [number, number, number, number]));
      shared.uToLight.value.copy(toward);
    },
    again: all,
    dispose() {
      for (const target of [four, sum, sky, ...suns]) target.dispose();
      for (const one of Object.values(materials)) one.dispose();
      everything.dispose();
    },
  };
}
