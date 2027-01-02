import { type BufferGeometry, CustomBlending, DoubleSide, GLSL3, type InstancedBufferAttribute, type IUniform, Mesh, OneFactor, OneMinusSrcAlphaFactor, PerspectiveCamera, Scene, ShaderMaterial, type Texture, Vector2, Vector3, Vector4, WebGLRenderer } from "three";
import { buildingOf } from "../../floor/building";
import { between, cornersOf, edgesOf, fitCamera } from "../../floor/camera";
import { layFlat, move } from "../../floor/straighten";
import { stepsOf } from "../../floor/stairs";
import type { Blockage, Camera, Line, Rect, Size, XY, XYZ } from "../../floor/types";
import { flyTo } from "../../motion/flight";
import type { Moment } from "../../motion/moment";
import { fontIsThere, lettersOf } from "../letters";
import type { Play, Shot, Stage } from "../stage";
import { type Baked, createBake } from "./bake";
import { createFilm } from "./film";
import * as dress from "./materials";
import { bandGeometry, boxGeometry, edgeTexture, numberGeometry, type Part, pictureOf, quad, regionOf, signGeometry, thingGeometry } from "./shapes";

// The building at night. The power is out, and the only light is the way out. Like every stage, it draws the moment it's given and
// remembers nothing about the one before.

type Chip = { onLost(): void; onRestored(): void };
type Uniforms = Record<string, IUniform>;

const MARGIN = 6;
const FAR_FLOOR = 700; // So the floor never ends in sight.
const SOFT = 1e4; // Further than any route.
const WORK_MS = 5; // How long the light may be worked on before the next picture.
const SHARP_SIGNS = 200; // Pixels for the letters on a sign.

export function createNight(host: HTMLElement, { onLost, onRestored }: Chip): Stage {
  const renderer = new WebGLRenderer({ antialias: false, alpha: false, powerPreference: "high-performance" });
  renderer.autoClear = false;
  renderer.setClearColor(0, 0);
  const canvas = renderer.domElement;
  Object.assign(canvas.style, { position: "absolute", inset: "0", width: "100%", height: "100%" });
  canvas.dataset.scene = "night";
  host.append(canvas);
  const film = createFilm(renderer);
  const scene = new Scene();
  const eye = new PerspectiveCamera();
  eye.matrixAutoUpdate = false;
  let screen: Size = { width: 1, height: 1 };
  let set: (ReturnType<typeof build> & { prepared?: Promise<unknown> }) | null = null;
  let loads = 0;
  let isGone = false;

  const lost = () => {
    isGone = true;
    onLost();
  };
  const restored = () => {
    isGone = false;
    set?.bake.again();
    onRestored();
  };
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", restored);

  function aim({ position, right, up, back, fov, offset }: Camera) {
    eye.matrix.makeBasis(new Vector3(...right), new Vector3(...up), new Vector3(...back)).setPosition(...position);
    eye.updateMatrixWorld(true);
    eye.fov = (fov * 180) / Math.PI;
    eye.aspect = screen.width / screen.height;
    eye.near = Math.max(0.12, position[1] * 0.06);
    eye.far = 260 + position[1] * 5;
    eye.setViewOffset(screen.width, screen.height, offset[0], offset[1], screen.width, screen.height);
  }

  const clear = () => {
    loads++;
    const old = set;
    set = null;
    scene.clear();
    renderer.setRenderTarget(null);
    renderer.clear();
    return Promise.resolve(old?.prepared).then(() => old?.dispose());
  };

  const stage: Stage = {
    clear: () => void clear(),
    async load(play) {
      void clear();
      const own = loads;
      if (play.font) await fontIsThere(play.font, "Exit AB0123456789");
      if (own !== loads) return;
      const next: NonNullable<typeof set> = (set = build(play, renderer, scene));
      next.prepared = (async () => {
        renderer.setRenderTarget(film.scene);
        const compiled = renderer.compileAsync(scene, eye);
        renderer.setRenderTarget(null);
        await compiled;
        // The light of all routes, a few milliseconds at a time. So whatever moves on the page keeps moving.
        const jobs = (play.lines ?? []).flatMap((line) => next.bake.prepareRoute(line));
        const gl = renderer.getContext();
        while (jobs.length > 0 && own === loads && !isGone) {
          await new Promise((done) => requestAnimationFrame(done));
          const began = performance.now();
          while (jobs.length > 0 && performance.now() - began < WORK_MS) {
            jobs.shift()!();
            gl.flush();
            if (jobs.length % 3 === 0) break;
          }
        }
        for (const job of jobs) job();
      })();
      await next.prepared;
    },
    resize(size, pixels) {
      screen = size;
      renderer.setSize(pixels.width, pixels.height, false);
      film.resize(pixels);
    },
    show(shot) {
      if (!set || isGone) return null;
      const { moment, view, home, free, photo, walk, shade } = shot;
      const turned = { ...view, turn: view.turn * moment.tilt, tilt: view.tilt * moment.tilt };
      const above = between(fitCamera(set.photo, { ...turned, zoom: 1 }, screen, photo), fitCamera(set.edges, turned, screen, free, home), moment.straight, screen);
      const camera = walk ? flyTo(above, walk.stand, walk.share, screen, middleOf(shade, screen)) : above;
      aim(camera);
      set.pose(shot, camera, screen);

      set.below(true);
      renderer.setRenderTarget(film.below);
      renderer.clear();
      renderer.render(scene, eye);
      set.below(false, film.below.texture, new Vector2(1 / film.below.width, 1 / film.below.height));
      renderer.setRenderTarget(film.scene);
      renderer.clear();
      renderer.render(scene, eye);
      const words = shade ? new Vector4((shade.x + shade.width / 2) / screen.width, 1 - (shade.y + shade.height / 2) / screen.height, shade.width / 2 / screen.width, shade.height / 2 / screen.height) : new Vector4();
      film.develop(words, shade ? 0.7 * (walk?.share ?? 0) : 0);
      return camera;
    },
    cost(shot) {
      const gl = renderer.getContext();
      const pixel = new Uint8Array(4);
      const times = [0, 1, 2].map(() => {
        const began = performance.now();
        if (stage.show(shot)) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        return performance.now() - began;
      });
      return times.sort((p, q) => p - q)[1];
    },
    dispose() {
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", restored);
      canvas.remove();
      void clear().then(() => {
        film.dispose();
        renderer.dispose();
        renderer.forceContextLoss();
      });
    },
  };
  return stage;
}

function build(play: Play, renderer: WebGLRenderer, scene: Scene) {
  const { floor, photo, size, numbers = [], font, doorTexts = [], exitNames = {} } = play;
  const region = regionOf(floor, MARGIN);
  const half = floor.halfWidth;
  const { boxes, doors, exits, heights } = buildingOf({ floor, sign: { doors: floor.doors.map((_, i) => ({ label: doorTexts[i] ?? null })) } as never });
  const trash: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(thing: T) => {
    trash.push(thing);
    return thing;
  };
  const bake = keep(createBake(renderer, boxes, region));
  const empty = (): Vector4 => new Vector4(0, 0, 0, 0);

  const shared: Uniforms = Object.fromEntries(Object.entries({
    uMirror: 1, uHigh: 0, uEye: new Vector3(), uInside: 0, uAmbient: 0.1, uTops: 0.3,
    uRegion: new Vector4(region.x, region.y, region.width, region.height),
    uPlan: bake.plan, uLamps: bake.lamps, uEdge: keep(edgeTexture(floor, region)),
    uLightA: null, uAimA: null, uLightB: null, uAimB: null, uLitA: empty(), uLitB: empty(), uPower: new Vector2(),
    uLamp: [empty(), empty(), empty(), empty()], uShine: empty(),
    uBelow: null, uPolish: 1, uTexel: new Vector2(), uBlades: 0,
  }).map(([name, value]) => [name, { value }]));

  const material = (code: { vertex: string; fragment: string }, own: Record<string, unknown> = {}, isFlat = false) =>
    keep(new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: code.vertex, fragmentShader: code.fragment, side: DoubleSide,
      uniforms: { ...shared, ...Object.fromEntries(Object.entries(own).map(([name, value]) => [name, { value }])) },
      // Things without thickness lie over what's behind them, and their alpha is how much of it they cover.
      ...(isFlat ? { transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor } : {}),
    }));
  const put = (geometry: BufferGeometry, dressed: ShaderMaterial, order = 0) => {
    const mesh = new Mesh(keep(geometry), dressed);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    scene.add(mesh);
    return mesh;
  };

  const standing = put(boxGeometry(boxes), material(dress.boxes), 0);
  const middle = { x: region.x + region.width / 2, y: region.y + region.height / 2 };
  const ground = put(quad({ x: middle.x - FAR_FLOOR, y: middle.y - FAR_FLOOR, width: 2 * FAR_FLOOR, height: 2 * FAR_FLOOR }), material(dress.floor), 1);
  const ceiling = put(quad(region), material(dress.ceiling), 1);

  const photoCorners = cornersOf(size).map(([x, , z]) => move(layFlat(floor.straight), { x, y: z }));
  const sheet = put(photoSheet(photoCorners), material(dress.sheet, { uPhoto: keep(pictureOf(photo)), uShown: 1 }, true), 2);

  // The numbers on the floor of their rooms, for the view from above.
  const written = font && numbers.length > 0 ? lettersOf(numbers.map(({ text }) => text), font) : null;
  const onFloor = written && put(numberGeometry(numbers, written), material(dress.numbers, { uText: keep(pictureOf(written.canvas)), uShown: 1 }, true), 3);

  const steps = floor.exits.flatMap((exit) => stepsOf(exit, floor));
  const stairs = steps.length > 0 ? put(bandGeometry(steps.map(({ a, b }) => ({ points: [a, b], walked: [0, 0] }))), material(dress.stairs, {}, false), 3) : null;

  // The signs: one over every way out, and one beside every door, for someone who walks there.
  const named = doors.flatMap(({ text, blade, angle }) => (text ? [{ text, blade, angle }] : []));
  const words = [...exits.map(({ id }) => exitNames[id] ?? "Exit"), ...named.map(({ text }) => text)];
  const letters = font && words.length > 0 ? lettersOf(words, font, SHARP_SIGNS) : null;
  const signs = letters && put(signGeometry(words.length), material(dress.sign, { uText: keep(pictureOf(letters.canvas)) }, true), 7);
  const setSign = (i: number, values: Record<string, number[]>) => {
    for (const [name, list] of Object.entries(values)) {
      const attribute = signs!.geometry.getAttribute(name) as InstancedBufferAttribute;
      (attribute.array as Float32Array).set(list, i * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  };
  const wordsOn = (i: number, high: number, wide: number) => {
    const { sizes, boxes: places } = letters!;
    const font_ = Math.min(high / 0.78, wide / sizes[i].width);
    return { words: [places[i].x, places[i].y, places[i].width, places[i].height], wordSize: [sizes[i].width * font_, sizes[i].height * font_] };
  };
  if (signs) {
    named.forEach(({ blade, angle }, k) => {
      const i = exits.length + k;
      const out: XYZ = [-Math.sin(angle), 0, Math.cos(angle)];
      const [wide, high] = [0.5 * half, 0.26 * half];
      setSign(i, { middle: [blade.x, heights.door + 0.33 * half + high / 2, blade.y], right: out, up: [0, 1, 0], size: [wide, high], state: [0, 0], ...wordsOn(i, 0.62 * high, 0.84 * wide) });
    });
  }

  const strips = new Map<Line, Mesh<BufferGeometry, ShaderMaterial>>();
  const stripOf = (line: Line) => {
    const known = strips.get(line);
    if (known) return known;
    const made = put(bandGeometry([{ points: line.points, walked: line.walked }]), material(dress.strip, { uLit: empty(), uStep: new Vector3(-1, SOFT, 0), uFlow: 0, uHalf: 0.25 * half, uPower: 1, uLong: line.length, uWay: 1 }, true), 4) as Mesh<BufferGeometry, ShaderMaterial>;
    strips.set(line, made);
    return made;
  };
  const marker = put(quad({ x: -1, y: -1, width: 2, height: 2 }), material(dress.you, { uMiddle: new Vector3(), uShown: 1 }, true), 6) as Mesh<BufferGeometry, ShaderMaterial>;

  // The frame around a way out is a lamp, like the glowing doorframes in real buildings.
  const portals = exits.map((exit) => {
    const line = 0.055 * half;
    const [wide, high] = [exit.width - 0.5 * half, heights.door];
    // A thin line on the hallway's side of the wall, a little in front of it.
    const [thick, z] = [0.05 * half, -0.25 * half];
    const parts: Part[] = [
      { middle: [0, high + line / 2, z], size: [wide + 2 * line, line, thick], isLamp: true },
      ...[-1, 1].map((side): Part => ({ middle: [(side * (wide + line)) / 2, high / 2, z], size: [line, high, thick], isLamp: true })),
    ];
    const mesh = put(thingGeometry(parts), material(dress.thing, { uColor: GREEN, uOn: 0, uStripes: 0, uStand: new Vector4(exit.at.x, exit.at.y, exit.angle - Math.PI / 2, 1), uDrop: 0, uGrow: 1 }), 2) as Mesh<BufferGeometry, ShaderMaterial>;
    return { exit, mesh };
  });
  const gates = new Map<Blockage, Mesh<BufferGeometry, ShaderMaterial>>();
  const gateOf = (blockage: Blockage) => {
    const known = gates.get(blockage);
    if (known) return known;
    const long = 2 * half - 0.42 * half;
    const parts: Part[] = [
      { middle: [0, 0.62 * half, 0], size: [long, 0.42 * half, 0.14 * half] },
      { middle: [0, 0.875 * half, 0], size: [long, 0.07 * half, 0.1 * half], isLamp: true },
      { middle: [0, 0.365 * half, 0], size: [long, 0.07 * half, 0.1 * half], isLamp: true },
      ...[-1, 1].map((side): Part => ({ middle: [side * (long / 2 - 0.12 * half), 0.45 * half, 0], size: [0.1 * half, 0.9 * half, 0.24 * half] })),
    ];
    const { at, angle } = blockage;
    const made = put(thingGeometry(parts), material(dress.thing, { uColor: RED, uOn: 0, uStripes: 1, uStand: new Vector4(at.x, at.y, angle + Math.PI / 2, 1), uDrop: 0, uGrow: 1 }), 2) as Mesh<BufferGeometry, ShaderMaterial>;
    gates.set(blockage, made);
    return made;
  };

  const lightOwners: (string | null)[] = [null, null];
  const bound: (Line | null)[] = [null, null];
  const none: Baked | null = null;

  return {
    bake,
    photo: photoCorners.map(({ x, y }): XYZ => [x, 0, y]),
    edges: edgesOf(floor, heights.low),
    /** The world below the floor, as the floor reflects it. */
    below(isIt: boolean, seen: Texture | null = null, texel?: Vector2) {
      shared.uMirror.value = isIt ? -1 : 1;
      shared.uBelow.value = seen;
      if (texel) shared.uTexel.value = texel;
      ground.visible = !isIt;
      // What lies on the floor isn't reflected in it.
      for (const mesh of [onFloor, stairs, marker, sheet, ...strips.values()]) if (mesh) mesh.layers.set(isIt ? 1 : 0);
    },
    pose({ moment, walk, flow = 0, mark = null, step }: Shot, camera: Camera, screen: Size) {
      const inside = walk?.share ?? 0;
      const grown = ease(Math.min(1, Math.max(0, (inside - 0.35) / 0.5)));
      const high = (heights.low + (heights.wall - heights.low) * grown) * moment.walls;
      shared.uHigh.value = Math.max(1e-3, high);
      shared.uEye.value.set(...camera.position);
      shared.uInside.value = ease(Math.min(1, Math.max(0, (inside - 0.45) / 0.55)));
      shared.uBlades.value = ease(Math.min(1, Math.max(0, (high / heights.door - 1) * 5)));
      standing.visible = moment.walls > 0;
      ceiling.visible = grown > 0;
      sheet.visible = moment.lift < 1;
      sheet.material.uniforms.uShown.value = 1 - ease(moment.lift);
      if (onFloor) {
        const shown = Math.max(0, 1 - 2.2 * inside) * Math.max(0, moment.walls * 3 - 2);
        onFloor.visible = shown > 0;
        onFloor.material.uniforms.uShown.value = shown;
      }
      if (stairs) stairs.visible = moment.walls > 0.9;

      // The strips: each one has up to two lit pieces.
      const lit = new Map<Line, { pieces: [number, number][]; back: boolean }>();
      for (const { line, from, to, back = false } of moment.ways) {
        const known = lit.get(line) ?? { pieces: [], back };
        known.pieces.push([from * line.length, to * line.length]);
        lit.set(line, { ...known, back: known.back || back });
      }
      for (const line of lit.keys()) stripOf(line);
      for (const [line, mesh] of strips) {
        const now = lit.get(line);
        mesh.visible = now !== undefined;
        if (!now) continue;
        const { uLit, uFlow, uStep, uWay } = mesh.material.uniforms;
        const [first, second = [0, 0]] = now.pieces;
        uLit.value.set(...first, ...second);
        uFlow.value = flow;
        uWay.value = now.back ? -1 : 1;
        uStep.value.set(step && step.amount > 0 ? step.from : -1, step && step.amount > 0 ? step.to : SOFT, (step?.amount ?? 0) * (1 - inside));
      }
      const [lights, powers] = [[shared.uLightA, shared.uLightB], [0, 0]];
      const aims = [shared.uAimA, shared.uAimB];
      const pieces = [shared.uLitA, shared.uLitB];
      const wanted = [...lit.keys()].slice(0, 2);
      for (let slot = 0; slot < 2; slot++) if (bound[slot] && !wanted.includes(bound[slot]!)) bound[slot] = null;
      for (const line of wanted) {
        let slot = bound.indexOf(line);
        if (slot < 0) bound[(slot = bound.indexOf(null))] = line;
        const baked = bake.routeOf(line) ?? none;
        if (!baked) continue;
        lights[slot].value = baked.light;
        aims[slot].value = baked.aim;
        powers[slot] = 1;
        // A strip that is lit up to one of its ends also lights what lies beyond it.
        const ends = lit.get(line)!.pieces.map(([from, to]) => (to <= from ? [0, 0] : [from <= 0 ? -SOFT : from, to >= line.length ? SOFT : to]));
        pieces[slot].value.set(...(ends[0] as [number, number]), ...((ends[1] ?? [0, 0]) as [number, number]));
      }
      const strength = (STRIP_LIGHT - 0.28 * ease(inside)) * moment.walls;
      shared.uPower.value.set(powers[0] * strength, powers[1] * strength);

      // The lamps: the signs of two ways out, what blocks the way, and you.
      const shining = Object.entries(moment.light).filter(([id, share]) => share > 0 && exits.some((exit) => exit.id === id)).slice(0, 2);
      lightOwners.forEach((owner, i) => { if (owner && !shining.some(([id]) => id === owner)) lightOwners[i] = null; });
      const shine = [0, 0, 0, 0];
      for (const [id, share] of shining) {
        let channel = lightOwners.indexOf(id);
        if (channel < 0) lightOwners[(channel = lightOwners.indexOf(null))] = id;
        const { at, angle, width } = exits.find((exit) => exit.id === id)!;
        const spot = { x: at.x - Math.cos(angle) * 0.5 * half, y: at.y - Math.sin(angle) * 0.5 * half };
        bake.lamp(channel, spot, angle + Math.PI / 2, width * 0.7);
        shared.uLamp.value[channel].set(spot.x, heights.door * 0.95, spot.y, 9 * half);
        shine[channel] = 1.7 * share * moment.walls;
      }
      const block = moment.blockages.find(({ amount }) => amount > 0);
      if (block) {
        const { at, angle } = block.blockage;
        bake.lamp(2, at, angle + Math.PI / 2, half);
        shared.uLamp.value[2].set(at.x, 0.9 * half, at.y, 7 * half);
        shine[2] = 2.6 * ease(Math.min(1, Math.max(0, block.amount * 2 - 1))) * moment.walls;
      }
      for (const { blockage } of moment.blockages) gateOf(blockage);
      for (const [blockage, mesh] of gates) {
        const amount = moment.blockages.find((one) => one.blockage === blockage)?.amount ?? 0;
        mesh.visible = amount > 0 && moment.walls > 0;
        mesh.material.uniforms.uDrop.value = (1 - amount) * 3 * half;
        mesh.material.uniforms.uOn.value = Math.min(1, amount * 1.5);
      }
      const you = floor.start ?? mark;
      const outside = Math.max(0, 1 - 2.5 * inside);
      marker.visible = you !== null && moment.you * outside > 0;
      if (you) {
        const { uMiddle, uShown } = marker.material.uniforms;
        uMiddle.value.set(you.x, you.y, 0.52 * half);
        uShown.value = moment.you * outside;
        bake.lamp(3, you, 0, 0.3 * half);
        shared.uLamp.value[3].set(you.x, 0.8 * half, you.y, 2.4 * half);
        shine[3] = 0.55 * moment.you * (1 - inside) * moment.walls;
      }
      shared.uShine.value.set(...(shine as [number, number, number, number]));

      portals.forEach(({ exit, mesh }) => {
        mesh.visible = moment.walls > 0;
        mesh.material.uniforms.uOn.value = moment.light[exit.id] ?? 0;
        mesh.material.uniforms.uGrow.value = Math.max(1e-3, Math.min(1, high / heights.door));
      });
      if (signs) {
        signs.visible = moment.walls > 0.6;
        exits.forEach((exit, i) => setSign(i, exitSign(exit, i, moment, inside, camera, screen)));
      }
    },
    dispose() {
      for (const thing of trash) thing.dispose();
    },
  };

  /** In the hallway it hangs over its door. From above it's bigger, stands behind the door and faces you. */
  function exitSign(exit: (typeof exits)[number], i: number, moment: Moment, inside: number, camera: Camera, screen: Size) {
    const isNamed = exitNames[exit.id] !== undefined;
    const t = ease(Math.min(1, Math.max(0, (inside - 0.25) / 0.6)));
    const mix = (p: number, q: number) => p + (q - p) * t;
    const out: XYZ = [-Math.sin(exit.angle), 0, Math.cos(exit.angle)];
    const turned = (from: XYZ, to: XYZ): XYZ => {
      const sum = from.map((value, k) => mix(value, to[k])) as XYZ;
      const length = Math.hypot(...sum) || 1;
      return sum.map((value) => value / length) as XYZ;
    };
    // From above it's as big as words have to be to be read, whatever the size of the building.
    const distance_ = Math.hypot(...camera.position.map((value, k) => value - [exit.at.x, 0, exit.at.y][k]));
    const unit = (2 * distance_ * Math.tan(camera.fov / 2)) / screen.height;
    const bigHigh = (isNamed ? 36 : 22) * unit;
    const [highAbove, wideAbove] = [bigHigh, bigHigh * (isNamed ? 2.75 : 2.2)];
    const [highHere, wideHere] = [0.44 * half, 1.25 * half];
    const [high, wide] = [mix(Math.min(highAbove, 8 * half), highHere), mix(Math.min(wideAbove, 20 * half), wideHere)];
    const beyond = mix(wide * 0.1 + 0.6 * half, -0.34 * half);
    return {
      middle: [exit.at.x + Math.cos(exit.angle) * beyond, mix(heights.low + high * 0.75, heights.door - 0.16 * half + highHere / 2), exit.at.y + Math.sin(exit.angle) * beyond],
      right: turned(camera.right, out), up: turned(camera.up, [0, 1, 0]), size: [wide, high],
      state: [moment.light[exit.id] ?? 0, 1],
      ...wordsOn(i, 0.56 * high, 0.8 * wide),
    };
  }
}

/** Words on the left of a wide screen move the hallway to the right, so its strip never runs under them. */
const middleOf = (words: Rect | null | undefined, { width, height }: Size) => (words && width > 1.2 * height ? Math.min(0.72, Math.max(0.5, (words.x + words.width) / width + 0.12)) : 0.5);

const STRIP_LIGHT = 0.62;
const GREEN = new Vector3(0.03, 1, 0.36);
const RED = new Vector3(1, 0.045, 0.02);
const ease = (t: number) => t * t * (3 - 2 * t);

const photoSheet = (corners: XY[]) => {
  const shape = quad({ x: 0, y: 0, width: 1, height: 1 });
  const position = shape.getAttribute("position");
  const uv = position.clone();
  corners.forEach(({ x, y }, i) => position.setXYZ(i, x, y, 0));
  shape.setAttribute("inPhoto", uv);
  return shape;
};
