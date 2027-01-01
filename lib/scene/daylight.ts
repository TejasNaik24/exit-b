import {
  AddEquation, BufferAttribute, type BufferGeometry, BufferGeometry as Geometry, Camera, CustomBlending, DoubleSide, GLSL3,
  type IUniform, LinearFilter, MaxEquation, Mesh, NoBlending, OneFactor, RedFormat, RGBAFormat, Scene, ShaderMaterial, Vector2,
  Vector3, Vector4, type WebGLRenderer, WebGLRenderTarget,
} from "three";
import { mix } from "../floor/geometry";
import { glowFrom } from "../floor/glow";
import { type Hall, hallsOf } from "../floor/hall";
import { lightFrom } from "../floor/light";
import type { Floor, Rect, XY, XYZ } from "../floor/types";
import type { Look } from "./look";
import { add, blur, both, cast, glow } from "./shaders";

// Draws where the walls' shadows fall, once, into small pictures. After that, light costs next to nothing,
// has no grain and looks the same on every device.

const LONGER_SIDE = 1024; // Pixels.
// 255 divided by these gives a whole number, so adding up the samples loses nothing.
const SKY_SAMPLES = 51;
const SUN_SAMPLES = 15;
const EXITS = 3; // That many exits can have their light ready at the same time.
const FAR = 100; // Floor units. How far from the middle of the building the light of an exit stands.
const DOOR_SAMPLES = 15;
const AT_DOOR = 0.9; // How far outside the door its own light starts, so the doorframe cuts it to a beam.
const OVER_WALLS = 1.04; // Just above the walls, so what's behind them stays dark very far.
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

export type Daylight = {
  /** Says how much light comes in through each exit. The rest comes from the top left. */
  set(light: Record<string, number>): void;
  /** The pictures are gone after the graphics chip was taken away. This draws them again. */
  again(): void;
  dispose(): void;
};

type Shared = Record<string, IUniform>;

export function createDaylight(renderer: WebGLRenderer, shared: Shared, walls: BufferGeometry, floor: Floor, region: Rect, look: Pick<Look, "sunHeight" | "wallHeight" | "doorLight" | "doorLightReach">): Daylight {
  const scale = LONGER_SIDE / Math.max(region.width, region.height);
  const [width, height] = [Math.round(region.width * scale), Math.round(region.height * scale)];
  const picture = (format: typeof RedFormat | typeof RGBAFormat) =>
    new WebGLRenderTarget(width, height, { format, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
  const [four, sum, sky, ...suns] = [RGBAFormat, RedFormat, ...Array.from({ length: EXITS + 2 }, () => RedFormat)].map(picture);
  // The light from an exit's own door. Only for looks that have such a light.
  const doors = look.doorLight > 0 ? Array.from({ length: EXITS }, () => picture(RedFormat)) : [];
  const mixed = doors.length > 0 ? picture(RedFormat) : null;
  /** Whose light is in which picture. The first one is the light from nowhere special. */
  const owners: (string | null)[] = suns.map(() => null);

  const material = (code: { vertex: string; fragment: string }, uniforms: Shared, blending: object) =>
    new ShaderMaterial({ glslVersion: GLSL3, vertexShader: code.vertex, fragmentShader: code.fragment, uniforms, depthTest: false, depthWrite: false, ...blending });
  const sumUp = { blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor };
  const materials = {
    cast: material(cast, { ...shared, uLight: { value: new Vector3() }, uChannel: { value: new Vector4() } }, { ...sumUp, blendEquation: MaxEquation, side: DoubleSide }),
    add: material(add, { uFrom: { value: four.texture }, uShare: { value: 0 } }, { ...sumUp, blendEquation: AddEquation }),
    both: material(both, { uRegion: shared.uRegion, uHidden: { value: sum.texture }, uGlowing: { value: four.texture }, uFrom: { value: new Vector2() }, uOut: { value: new Vector2() }, uReach: { value: look.doorLightReach } }, { blending: NoBlending }),
    glow: material(glow, { uRegion: shared.uRegion }, { ...sumUp, blendEquation: MaxEquation, side: DoubleSide }),
    blur: material(blur, { uFrom: { value: sum.texture }, uStep: { value: new Vector2() } }, { blending: NoBlending }),
  };
  const everything = new Geometry();
  everything.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const camera = new Camera();
  const lanes = laneGeometry(doors.length > 0 ? hallsOf(floor) : []);
  const scenes = {
    cast: new Scene().add(new Mesh(walls, materials.cast)),
    glow: new Scene().add(new Mesh(lanes, materials.glow)),
    both: new Scene().add(new Mesh(everything, materials.both)),
    add: new Scene().add(new Mesh(everything, materials.add)),
    blur: new Scene().add(new Mesh(everything, materials.blur)),
  };
  for (const scene of Object.values(scenes)) scene.children[0].frustumCulled = false;

  /** Draws where the light of these lamps doesn't get. `after` can make something else of it, before it gets soft. */
  function draw(into: WebGLRenderTarget, lights: XYZ[], softness: number, after?: () => WebGLRenderTarget) {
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
    materials.blur.uniforms.uFrom.value = (after?.() ?? sum).texture;
    materials.blur.uniforms.uStep.value.set(softness / region.width, softness / region.height);
    renderer.setRenderTarget(into);
    renderer.render(scenes.blur, camera);
    renderer.setRenderTarget(null);
  }

  const middle = { x: region.x + region.width / 2, y: region.y + region.height / 2 };
  const from = (id: string | null, far = id === null ? 5 * FAR : FAR): XY => {
    const angle = lightFrom(floor, id);
    return { x: middle.x + Math.cos(angle) * far, y: middle.y + Math.sin(angle) * far };
  };

  /** The sun is a disc, so shadows get softer the longer they are. */
  function sunAt({ x, y }: XY): XYZ[] {
    const away = Math.hypot(x - middle.x, y - middle.y);
    const high = away * Math.tan(look.sunHeight);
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
  function drawSun(slot: number) {
    draw(suns[slot], sunAt(from(owners[slot])), 0.3);
    const exit = floor.exits.find(({ id }) => id === owners[slot]);
    if (!exit || !doors[slot - 1]) return;
    const { at, angle, width } = exit;
    const samples = Array.from({ length: DOOR_SAMPLES }, (_, i): XYZ => {
      const aside = ((i + 0.5) / DOOR_SAMPLES - 0.5) * width;
      return [at.x + Math.cos(angle) * AT_DOOR - Math.sin(angle) * aside, look.wallHeight * OVER_WALLS, at.y + Math.sin(angle) * AT_DOOR + Math.cos(angle) * aside];
    });
    draw(doors[slot - 1], samples, 0.5, () => {
      const lit = lanes.getAttribute("lit") as BufferAttribute;
      const light = glowFrom(floor, exit.id);
      const spots = lanes.getAttribute("spot");
      for (let i = 0; i < lit.count; i++) lit.setX(i, light({ x: spots.getX(i), y: spots.getY(i) }));
      lit.needsUpdate = true;
      renderer.setRenderTarget(four);
      renderer.clear();
      renderer.render(scenes.glow, camera);
      materials.both.uniforms.uFrom.value.set(at.x, at.y);
      materials.both.uniforms.uOut.value.set(Math.cos(angle), Math.sin(angle));
      renderer.setRenderTarget(mixed);
      renderer.render(scenes.both, camera);
      return mixed!;
    });
  }

  const all = () => {
    drawSky();
    suns.forEach((_, slot) => {
      if (slot === 0 || owners[slot] !== null) drawSun(slot);
    });
  };
  all();
  doors.forEach(({ texture }, i) => (shared[`uDoor${i + 1}`].value = texture));
  shared.uSky.value = sky.texture;
  suns.forEach(({ texture }, slot) => (shared[`uSun${slot}`].value = texture));

  return {
    set(light) {
      const shares = Object.entries(light).filter(([id, share]) => share > 0 && floor.exits.some((exit) => exit.id === id)).sort((p, q) => q[1] - p[1]).slice(0, EXITS);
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
      for (const target of [four, sum, sky, ...suns, ...doors]) target.dispose();
      mixed?.dispose();
      for (const one of Object.values(materials)) one.dispose();
      everything.dispose();
      lanes.dispose();
    },
  };
}

/** The floor of the hallways. Both edges of a rib are as bright as its middle, which is in `spot`. */
function laneGeometry(halls: Hall[]) {
  const [position, spot, index]: number[][] = [[], [], []];
  for (const hall of halls) {
    hall.forEach(([left, right], rib) => {
      const i = position.length / 3;
      const middle = mix(left, right, 0.5);
      position.push(left.x, left.y, 0, right.x, right.y, 0);
      spot.push(middle.x, middle.y, middle.x, middle.y);
      if (rib < hall.length - 1) index.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
    });
  }
  const geometry = new Geometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute("spot", new BufferAttribute(new Float32Array(spot), 2));
  geometry.setAttribute("lit", new BufferAttribute(new Float32Array(position.length / 3), 1));
  geometry.setIndex(index);
  return geometry;
}
