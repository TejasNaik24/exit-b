import {
  BoxGeometry, BufferAttribute, BufferGeometry, DataTexture, DataUtils, DoubleSide, GLSL3, GreaterDepth, HalfFloatType,
  InstancedBufferAttribute, InstancedBufferGeometry, type IUniform, LinearFilter, LinearMipmapLinearFilter, Matrix3, Mesh,
  PerspectiveCamera, RedFormat, Scene, ShaderMaterial, Texture, Vector2, Vector3, Vector4, WebGLRenderer,
} from "three";
import { BARRIER, barrierHeight, barrierLength } from "../floor/blockage";
import { between, cornersOf, edgesOf, fitCamera } from "../floor/camera";
import { distance, mix } from "../floor/geometry";
import { hallsOf } from "../floor/hall";
import type { FloorNumber } from "../floor/rooms";
import { layFlat, move, toFlat } from "../floor/straighten";
import { stepsOf } from "../floor/stairs";
import { swingOf, swingOut, type Swing } from "../floor/swing";
import type { Blockage, Camera, Floor, FloorExit, Line, PaperLight, Rect, Size, View, Wall, Wave, XY, XYZ } from "../floor/types";
import type { Moment } from "../motion/moment";
import { createDaylight, type Daylight } from "./daylight";
import { measureEdge } from "./edge";
import { type Font, fontIsThere, type Letters, lettersOf } from "./letters";
import { EDGE, type Look, MARK, rgbOf, STEP } from "./look";
import { ribbon, type Strip } from "./ribbon";
import * as shaders from "./shaders";

// The floor in 3D. It draws the moment it is given and remembers nothing about the one before.
// This is the only file, with daylight.ts, that needs three. Load it with `await import(...)`, after the page is there.

/** Everything that doesn't change while you look at one sign. */
export type Play = {
  floor: Floor;
  photo: ImageBitmap | HTMLImageElement;
  /** In the photo's own pixels, the ones the reading counts in. */
  size: Size;
  light: PaperLight | null;
  wave: Wave | null;
  look: Look;
  /** The rooms' numbers, for a look that has a color for them. */
  numbers?: FloorNumber[];
  font?: Font;
};

export type Shot = {
  moment: Moment;
  view: View;
  /** The view nobody has touched. The building keeps the size it has there while it turns. */
  home: View;
  /** Where the floor may be, in CSS pixels. Nothing of it gets outside. */
  free: Rect;
  /** Where the photo is, before it turns into the floor. */
  photo: Rect;
  /** The part of the way that is lit, as distances walked, and how far everything else steps back. */
  step?: { from: number; to: number; amount: number };
  /** How far the arrows on the line have moved, in floor units. */
  flow?: number;
  dim?: number;
  /** Where someone might be, on a map that doesn't say it. The dot is there then. */
  mark?: XY | null;
};

export type Stage = {
  /** Puts a floor on the stage. It's ready when the promise is done, so the first picture doesn't stutter. */
  load(play: Play): Promise<void>;
  /** `screen` in CSS pixels, `pixels` in real ones. */
  resize(screen: Size, pixels: Size): void;
  /** Draws it right now. Use the camera it gives back for labels and clicks. null if nothing is loaded or the chip is gone. */
  show(shot: Shot): Camera | null;
  /** Draws it a few times and waits for the chip each time. Returns how many ms one picture really takes. It stops everything else, so ask only if you have to. */
  cost(shot: Shot): number;
  /** Empties it, for a page that shows no floor. */
  clear(): void;
  dispose(): void;
};

type Shared = Record<string, IUniform>;
type Options = ConstructorParameters<typeof ShaderMaterial>[0];

const MARGIN = 7; // Floor units around everything, so the plate's shadow has room.
/** How long the building's shadow on the page is. */
const shadowOf = ({ cast, wallHeight, plate, sunHeight }: Look) => (cast > 0 ? (wallHeight + plate) / Math.tan(sunHeight) : 0);
const GRID = 64; // The photo is bent in this many steps. At 1600 pixels that's off by less than half a pixel.
const EDGE_COLUMNS = 384;
const OPEN = Math.PI / 2; // How far a door swings open.

/** A color as the chip needs it. The numbers stay what they are in CSS. */
const color = (hex: string) => new Vector3(...rgbOf(hex).map((value) => value / 255));

/** A browser can take the graphics chip away, for example while the phone is locked. When it comes back, it has to be drawn again. */
type Chip = { onLost(): void; onRestored(): void };

export function createStage(host: HTMLElement, { onLost, onRestored }: Chip): Stage {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.autoClear = false;
  renderer.setClearColor(0, 0);
  const canvas = renderer.domElement;
  Object.assign(canvas.style, { position: "absolute", inset: "0", width: "100%", height: "100%" });
  host.append(canvas);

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
    set?.daylight.again();
    onRestored();
  };
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", restored);

  function aim({ position, right, up, back, fov, offset }: Camera, region: Rect, highest: number) {
    eye.matrix.makeBasis(new Vector3(...right), new Vector3(...up), new Vector3(...back)).setPosition(...position);
    eye.updateMatrixWorld(true);
    eye.fov = (fov * 180) / Math.PI;
    eye.aspect = screen.width / screen.height;
    const depths = [-20, highest].flatMap((y) =>
      cornersOf(region).map(([x, , z]) => -((region.x + x - position[0]) * back[0] + (y - position[1]) * back[1] + (region.y + z - position[2]) * back[2])));
    eye.near = Math.max(0.5, Math.min(...depths) * 0.9);
    eye.far = Math.max(eye.near + 1, Math.max(...depths) * 1.1);
    eye.setViewOffset(screen.width, screen.height, offset[0], offset[1], screen.width, screen.height);
  }

  const clear = () => {
    loads++;
    const old = set;
    set = null;
    scene.clear();
    renderer.clear();
    // While the chip is still preparing it, it can't be thrown away.
    return Promise.resolve(old?.prepared).then(() => old?.dispose());
  };

  const stage: Stage = {
    clear: () => void clear(),
    async load(play) {
      void clear();
      const own = loads;
      if (play.numbers?.length && play.font) await fontIsThere(play.font, play.numbers.map(({ text }) => text).join(""));
      if (own !== loads) return; // Another one came, or it was cleared.
      const next: NonNullable<typeof set> = (set = build(play, renderer, scene));
      await (next.prepared = renderer.compileAsync(scene, eye));
      if (set === next) next.warmUp();
    },
    resize(size, pixels) {
      screen = size;
      renderer.setSize(pixels.width, pixels.height, false);
    },
    show({ moment, view, home, free, photo, step, flow = 0, dim = 0, mark = null }) {
      if (!set || isGone) return null;
      const turned = { ...view, turn: view.turn * moment.tilt, tilt: view.tilt * moment.tilt };
      // The photo is always there as a whole, even if you then stand close to the floor.
      const camera = between(fitCamera(set.photo, { ...turned, zoom: 1 }, screen, photo), fitCamera(set.edges, turned, screen, free, home), moment.straight, screen);
      aim(camera, set.region, set.highest);
      set.pose(moment, screen, step ?? { from: 0, to: 0, amount: 0 }, flow, dim, mark);
      renderer.clear();
      renderer.render(scene, eye);
      return camera;
    },
    cost(shot) {
      const gl = renderer.getContext();
      const pixel = new Uint8Array(4);
      const times = [0, 1, 2].map(() => {
        const began = performance.now();
        // The browser only lets go of a pixel once the chip is done. Without that, we'd measure how fast we can ask.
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
        renderer.dispose();
        renderer.forceContextLoss();
      });
    },
  };
  return stage;
}

/** Everything on the stage for one sign. */
function build({ floor, photo, size, light, wave, look, numbers = [], font }: Play, renderer: WebGLRenderer, scene: Scene) {
  const { straight, outline } = floor;
  const photoCorners = cornersOf(size).map(([x, , z]) => move(layFlat(straight), { x, y: z }));
  // What Gemini saw lies on the photo, and the photo isn't straight yet.
  const flat = toFlat(straight);
  const seenAt = (p: XY) => move(flat, p);
  const region = regionOf(floor, MARGIN + shadowOf(look));
  const trash: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(thing: T) => {
    trash.push(thing);
    return thing;
  };

  const shared: Shared = Object.fromEntries(
    Object.entries({
      uScreen: 1, uStraight: 0, uWalls: 0, uDrawn: 0, uYou: 0, uLift: 0, uClean: 0, uTrim: 0, uDim: 0, uWave: 0, uGlow: 0, uFlow: 0,
      uRegion: new Vector4(region.x, region.y, region.width, region.height),
      uSize: new Vector2(straight.width, straight.depth),
      uPhotoSize: new Vector2(size.width, size.height),
      uToFloor: new Matrix3().set(...(straight.toFloor as Parameters<Matrix3["set"]>)),
      uSky: null, uSun0: null, uSun1: null, uSun2: null, uSun3: null,
      uSuns: new Vector4(1, 0, 0, 0), uToLight: new Vector2(), uShade: new Vector2(look.sky, look.sun),
      uDoor1: null, uDoor2: null, uDoor3: null, uDoorLight: look.doorLight,
      uWallSize: new Vector2(look.wallWidth, look.wallHeight), uPlate: look.plate,
      uPhoto: keep(photoTexture(photo)), uPaper: keep(paperTexture(light)), uEdge: keep(edgeTexture(floor, region)),
      uBlack: light?.black ?? 0, uSwap: Number(light?.swap ?? false), uPrint: look.print,
      uFloor: color(look.floor), uWall: color(look.wall), uWallTop: color(look.wallTop),
      uStep: new Vector3(),
    }).map(([name, value]) => [name, { value }]),
  );

  const material = (code: { vertex: string; fragment: string }, own: Record<string, unknown> = {}, options: Options = {}) =>
    keep(new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: code.vertex, fragmentShader: code.fragment,
      uniforms: { ...shared, ...Object.fromEntries(Object.entries(own).map(([name, value]) => [name, { value }])) },
      ...options,
    }));
  const see = { transparent: true, depthWrite: false };
  const put = (geometry: BufferGeometry, dress: ShaderMaterial, order = 0) => {
    const mesh = new Mesh(geometry, dress);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    scene.add(mesh);
    return mesh;
  };

  // What you see first: the photo, and the map that comes off it.
  const ground = put(keep(quad(region)), material(shaders.ground, { uCast: new Vector2(look.cast, shadowOf(look)), uNear: look.nearShadow ?? 0.28 }, see), 0);
  const paper = put(keep(photoGeometry(size, photoCorners)), material(shaders.photo, {}, see), 1);
  const net = (rows: XY[][][], height: number) => keep(netGeometry(rows, height, straight, seenAt, size));
  put(net([gridOn(region)], 0), material(shaders.sheet, {}, { transparent: true }), 2);
  // The hallways are made of the same paper, in their own color. A rib has three points, because the photo is bent.
  if (look.hall) {
    const ribs = hallsOf(floor).map((hall) => hall.map(([left, right]) => [left, mix(left, right, 0.5), right]));
    put(net(ribs, 0.02), material(shaders.sheet, { uFloor: color(look.hall) }, { transparent: true, side: DoubleSide }), 2.2);
  }
  if (look.numbers && font && numbers.length > 0) {
    const letters = lettersOf(numbers.map(({ text }) => text), font);
    const picture = keep(new Texture(letters.canvas));
    Object.assign(picture, { flipY: false, minFilter: LinearMipmapLinearFilter, anisotropy: 8, needsUpdate: true });
    put(keep(numberGeometry(numbers, letters, seenAt)), material(shaders.numbers, { uText: picture, uColor: color(look.numbers) }, see), 2.4);
  }
  const rim = put(keep(rimGeometry(outline)), material(shaders.rim, {}, { side: DoubleSide }));

  // What Gemini found.
  const hallways = floor.hallways.map(({ a, b }, i): Strip => ({ points: [a, b], seen: floor.seen.hallways[i].map(seenAt), walked: [0, distance(a, b)] }));
  const found = put(keep(bandGeometry(hallways)), material(shaders.found, { uColor: color(look.found), uHalf: 0, uLeast: 3, uHeight: 0.06 }, { ...see, side: DoubleSide }), 3);
  const waves = (wave?.hallways ?? []).map(({ a, b, atA, atB }): Strip => ({ points: [a, b], walked: [atA, atB] }));
  // Below the line to the exit. Above it, the wave would hide the line until the very end.
  const runner = put(keep(bandGeometry(waves)), material(shaders.wave, { uColor: color(look.wave ?? look.found), uHalf: floor.halfWidth, uLeast: 0, uHeight: 0.08 }, { ...see, depthWrite: true, side: DoubleSide }), 4);
  const dots = keep(dotGeometry(floor, seenAt, look));
  put(dots, material(shaders.dots, {}, { ...see, depthTest: false, side: DoubleSide }), 8);

  // The building.
  const walls = keep(wallGeometry(floor.walls, floor));
  const standing = [put(walls, material(shaders.walls))];
  const daylight: Daylight = keep(createDaylight(renderer, shared, walls, floor, region, look));

  const unit = keep(new BoxGeometry(1, 1, 1).translate(0.5, 0.5, 0));
  const doors = floor.exits.filter(({ isWayOut }) => isWayOut).map((exit) => ({ exit, mesh: put(unit, material(shaders.box, { uColor: color(look.wayOut), uStripe: color(look.wayOut), uStripes: 0 })) }));

  // Every door like on a plan. An exit only needs the quarter circle, its door already stands there.
  const line = (points: XY[], walked: number[]): Strip => ({ points, walked });
  const arcOf = ({ arc }: Swing) => line(arc, arc.map((_, i) => i / (arc.length - 1)));
  const open = look.swing === null ? [] : floor.doors.map((door) => swingOf(door, floor.walls));
  // Open doors that stand there, like the walls but thinner.
  if (look.swing !== null && look.leaf && open.length > 0) {
    const leaves = open.map(({ leaf: [a, b] }) => ({ a, b }));
    const own = { uWallSize: new Vector2(Math.min(0.3, look.wallWidth), look.wallHeight * look.leaf), uWallTop: color(look.swing) };
    standing.push(put(keep(wallGeometry(leaves, floor)), material(shaders.walls, own)));
  }
  const steps = look.stairs ? floor.exits.flatMap((exit) => stepsOf(exit, floor)).map(({ a, b }) => line([a, b], [0, 0])) : [];
  const swings = [
    ...(look.swing === null ? [] : [
      { open: null, strips: open.map(arcOf), uLeast: 1, tone: look.swing },
      { open: null, strips: open.map(({ leaf }) => line(leaf, [0, 0])), uLeast: 1.75, tone: look.swing },
      ...doors.map(({ exit }) => ({ open: exit.id, strips: [arcOf(swingOut(exit))], uLeast: 1.5, tone: look.wayOut })),
    ]),
    ...(look.stairs && steps.length > 0 ? [{ open: null, strips: steps, uLeast: STEP, tone: look.stairs }] : []),
  ].map(({ strips, uLeast, tone, open }) => ({
    open,
    mesh: put(keep(bandGeometry(strips)), material(shaders.swing, { uColor: color(tone), uHalf: 0, uLeast, uHeight: 0.1, uOpen: 0 }, { ...see, side: DoubleSide }), 5),
  }));

  const ways = new Map<Line, Mesh<BufferGeometry, ShaderMaterial>[]>();
  const wayOf = (line: Line) => {
    const known = ways.get(line);
    if (known) return known;
    const geometry = keep(bandGeometry([{ points: line.points, seen: line.seen.map(seenAt), walked: line.walked }]));
    const edge = { uRim: look.lineEdge ? EDGE : 0, uRimColor: color(look.lineEdge ?? look.wayOut) };
    const own = { uColor: color(look.wayOut), uHalf: look.lineWidth / 2, uLeast: 4, uHeight: 0.12, uRoom: line.room, uShown: new Vector2(), ...edge };
    // Behind a wall it's still there, but faint. So you never lose the way.
    const made = [
      put(geometry, material(shaders.way, { ...own, uOpacity: 1 }, { ...see, side: DoubleSide }), 6),
      put(geometry, material(shaders.way, { ...own, uOpacity: 0.5 }, { ...see, side: DoubleSide, depthFunc: GreaterDepth }), 7),
    ];
    ways.set(line, made);
    return made;
  };
  const wide = 2 * floor.halfWidth - look.wallWidth - 0.3;
  const area = keep(quad({ x: -0.5, y: -0.5, width: 1, height: 1 }));
  const blocks = new Map<Blockage, { bar: Mesh; zone: Mesh<BufferGeometry, ShaderMaterial> }>();
  const blockOf = (blockage: Blockage) => {
    const known = blocks.get(blockage);
    if (known) return known;
    const { at, angle } = blockage;
    const bar = put(unit, material(shaders.box, { uColor: color(look.blocked), uStripe: color("#ffffff"), uStripes: 5 }));
    const zone = put(area, material(shaders.zone, { uColor: color(look.blocked), uArea: new Vector2(BARRIER.zone, wide), uAmount: 0 }, { ...see, side: DoubleSide }), 5);
    zone.position.set(at.x, 0, at.y);
    zone.rotation.y = -angle;
    const made = { bar, zone };
    blocks.set(blockage, made);
    return made;
  };

  return {
    region,
    highest: barrierHeight(BARRIER, look.wallHeight) + 2,
    photo: photoCorners.map(({ x, y }): XYZ => [x, 0, y]),
    edges: edgesOf(floor, look.wallHeight),
    daylight,
    /** Sends the photo to the chip, so the first picture doesn't have to wait for it. */
    warmUp() {
      for (const name of ["uPhoto", "uPaper", "uEdge"]) renderer.initTexture(shared[name].value);
    },
    pose(moment: Moment, screen: Size, step: { from: number; to: number; amount: number }, flow: number, dim: number, mark: XY | null) {
      if (!floor.start && mark) {
        const { place } = dots.attributes as Record<string, InstancedBufferAttribute>;
        place.setXYZW(place.count - 1, mark.x, mark.y, mark.x, mark.y);
        place.needsUpdate = true;
      }
      const values = {
        uScreen: screen.height, uStraight: moment.straight, uWalls: moment.walls, uDrawn: moment.drawn, uYou: floor.start || mark ? moment.you : 0, uLift: moment.lift,
        uClean: moment.straight, uTrim: moment.tilt, uDim: dim, uWave: moment.wave, uGlow: moment.glow, uFlow: flow,
      };
      for (const [name, value] of Object.entries(values)) shared[name].value = value;
      shared.uStep.value.set(step.amount > 0 ? step.from : -1, step.amount > 0 ? step.to : Infinity, step.amount);
      daylight.set(moment.light);

      paper.visible = moment.lift < 1;
      ground.visible = rim.visible = moment.tilt > 0;
      found.visible = moment.drawn > 0;
      runner.visible = moment.glow > 0;
      for (const mesh of standing) mesh.visible = moment.walls > 0;

      const shown = new Map(moment.ways.map((way) => [way.line, way]));
      for (const line of shown.keys()) wayOf(line);
      for (const [line, meshes] of ways) {
        const way = shown.get(line);
        for (const mesh of meshes) {
          mesh.visible = way !== undefined;
          if (way) mesh.material.uniforms.uShown.value.set(way.from * line.length, way.to * line.length);
        }
      }

      const standingNow = new Map(moment.blockages.map(({ blockage, amount }) => [blockage, amount]));
      for (const blockage of standingNow.keys()) blockOf(blockage);
      for (const [blockage, { bar, zone }] of blocks) {
        const amount = standingNow.get(blockage) ?? 0;
        bar.visible = zone.visible = amount > 0 && moment.walls > 0;
        // It lies across, so it's turned a quarter from the way you walk.
        const long = barrierLength(blockage, floor.halfWidth, look.wallWidth);
        place(bar, blockage.at, blockage.angle + Math.PI / 2, [long, barrierHeight(blockage, look.wallHeight) * amount, BARRIER.thick], -long / 2);
        zone.material.uniforms.uAmount.value = amount;
      }

      for (const { open, mesh } of swings) {
        const share = Math.max(0, moment.walls * 4 - 3) * (open === null ? 1 : (moment.light[open] ?? 0));
        mesh.visible = share > 0;
        mesh.material.uniforms.uOpen.value = share;
      }

      for (const { exit, mesh } of doors) {
        mesh.visible = moment.walls > 0;
        placeDoor(mesh, exit, moment.light[exit.id] ?? 0, look.wallHeight * 0.92 * moment.walls);
        const [unusable, closed] = [moment.unusable[exit.id] ?? 0, moment.closed[exit.id] ?? 0];
        mesh.material.uniforms.uColor.value.copy(color(look.wayOut)).lerp(color(look.swing ?? look.wall), unusable).lerp(color(look.closed ?? look.blocked), closed);
      }
    },
    dispose() {
      for (const thing of trash) thing.dispose();
    },
  };
}

/** Puts a box on the floor. It starts `shift` along its own angle from `at`. */
function place(mesh: Mesh, { x, y }: XY, angle: number, scale: XYZ, shift: number) {
  mesh.position.set(x + Math.cos(angle) * shift, 0, y + Math.sin(angle) * shift);
  mesh.rotation.y = -angle;
  mesh.scale.set(...(scale.map((value) => Math.max(1e-3, value)) as XYZ));
}

/** A door hangs on the right, seen by someone walking out, and swings open to the outside. */
function placeDoor(mesh: Mesh, { at, angle, width }: FloorExit, open: number, height: number) {
  const hinge = { x: at.x - Math.sin(angle) * (width / 2), y: at.y + Math.cos(angle) * (width / 2) };
  place(mesh, hinge, angle - Math.PI / 2 + open * OPEN, [width, height, 0.3], 0);
}

function regionOf({ straight, outline, walls, exits }: Floor, margin: number): Rect {
  const points = [
    { x: 0, y: 0 }, { x: straight.width, y: straight.depth }, ...outline,
    ...walls.flatMap(({ a, b }) => [a, b]), ...exits.map(({ at }) => at),
  ];
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  const [left, top] = [Math.min(...xs) - margin, Math.min(...ys) - margin];
  return { x: left, y: top, width: Math.max(...xs) + margin - left, height: Math.max(...ys) + margin - top };
}

function geometryOf(attributes: Record<string, [ArrayLike<number>, number]>, index?: ArrayLike<number>) {
  const geometry = new BufferGeometry();
  for (const [name, [values, size]] of Object.entries(attributes)) geometry.setAttribute(name, new BufferAttribute(Float32Array.from(values), size));
  if (index) geometry.setIndex(new BufferAttribute(Uint32Array.from(index), 1));
  return geometry;
}

const quad = ({ x, y, width, height }: Rect) =>
  geometryOf({ position: [[x, y, 0, x + width, y, 0, x, y + height, 0, x + width, y + height, 0], 3] }, [0, 2, 1, 1, 2, 3]);

function photoGeometry({ width, height }: Size, corners: XY[]) {
  return geometryOf({ position: [corners.flatMap(({ x, y }) => [x, y, 0]), 3], pixelAt: [[0, 0, width, 0, 0, height, width, height], 2] }, [0, 2, 1, 1, 2, 3]);
}

const gridOn = ({ x, y, width, height }: Rect): XY[][] =>
  Array.from({ length: GRID + 1 }, (_, row) => Array.from({ length: GRID + 1 }, (_, column) => ({ x: x + (column / GRID) * width, y: y + (row / GRID) * height })));

/** Nets that lie on the map, row by row. Every knot knows where it is in the photo. */
function netGeometry(nets: XY[][][], height: number, { toPhoto, width, depth }: Floor["straight"], seenAt: (p: XY) => XY, size: Size) {
  const [position, seen, photoUv, index]: number[][] = [[], [], [], []];
  const depthAt = ({ x, y }: XY) => toPhoto[6] * x + toPhoto[7] * y + toPhoto[8];
  const normal = depthAt({ x: width / 2, y: depth / 2 });
  for (const rows of nets) {
    rows.forEach((row, r) => row.forEach((at, column) => {
      const i = seen.length / 2;
      const inPhoto = move(toPhoto, at);
      // Far outside of a steep photo, the math flips over. There's nothing to see there anyway.
      const fine = depthAt(at) / normal > 0.15;
      const spot = fine ? seenAt(at) : at;
      position.push(at.x, at.y, height);
      seen.push(spot.x, spot.y);
      photoUv.push(fine ? inPhoto.x / size.width : -1, fine ? inPhoto.y / size.height : -1);
      if (r < rows.length - 1 && column < row.length - 1) index.push(i, i + row.length, i + 1, i + 1, i + row.length, i + row.length + 1);
    }));
  }
  return geometryOf({ position: [position, 3], seen: [seen, 2], photoUv: [photoUv, 2] }, index);
}

/** One flat picture for each number. */
function numberGeometry(numbers: FloorNumber[], { boxes, sizes }: Letters, seenAt: (p: XY) => XY) {
  const [position, seen, inPicture, index]: number[][] = [[], [], [], []];
  numbers.forEach(({ at, height }, i) => {
    for (const [right, down] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const corner = { x: at.x + (right - 0.5) * sizes[i].width * height, y: at.y + (down - 0.5) * sizes[i].height * height };
      const spot = seenAt(corner);
      position.push(corner.x, corner.y, 0.05);
      seen.push(spot.x, spot.y);
      inPicture.push(boxes[i].x + right * boxes[i].width, boxes[i].y + down * boxes[i].height);
    }
    index.push(...[0, 2, 1, 1, 2, 3].map((k) => i * 4 + k));
  });
  return geometryOf({ position: [position, 3], seen: [seen, 2], inPicture: [inPicture, 2] }, index);
}

/** The sides of the plate under the building. */
function rimGeometry(outline: XY[]) {
  const area = outline.reduce((sum, p, i) => {
    const q = outline[(i + 1) % outline.length];
    return sum + p.x * q.y - q.x * p.y;
  }, 0);
  const [position, outward, index]: number[][] = [[], [], []];
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length];
    const length = distance(a, b) * Math.sign(area) || 1;
    const out = [(b.y - a.y) / length, -(b.x - a.x) / length];
    for (const { x, y } of [a, b]) {
      position.push(x, 0, y, x, -1, y);
      outward.push(...out, ...out);
    }
    index.push(...[0, 1, 2, 2, 1, 3].map((k) => i * 4 + k));
  });
  return geometryOf({ position: [position, 3], outward: [outward, 2] }, index);
}

function bandGeometry(strips: Strip[]) {
  const { tidy, tidySide, seen, seenSide, walked, edge, strip, index } = ribbon(strips);
  const position = Array.from({ length: edge.length }, (_, i) => [tidy[i * 2], tidy[i * 2 + 1], 0]).flat();
  return geometryOf(
    { position: [position, 3], seen: [seen, 2], side: [tidySide, 2], seenSide: [seenSide, 2], walked: [walked, 1], edge: [edge, 1], strip: [strip, 1] },
    index,
  );
}

function instances(shape: BufferGeometry, attributes: Record<string, [number[], number]>) {
  const geometry = new InstancedBufferGeometry();
  geometry.index = shape.index;
  for (const [name, attribute] of Object.entries(shape.attributes)) geometry.setAttribute(name, attribute);
  for (const [name, [values, size]] of Object.entries(attributes)) {
    geometry.setAttribute(name, new InstancedBufferAttribute(new Float32Array(values), size));
    geometry.instanceCount = values.length / size;
  }
  return geometry;
}

function wallGeometry(walls: Wall[], { start, straight }: Floor) {
  const from = start ?? { x: straight.width / 2, y: straight.depth / 2 };
  const away = walls.map(({ a, b }) => distance(from, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }));
  const furthest = Math.max(1, ...away);
  return instances(new BoxGeometry(1, 1, 1).translate(0.5, 0.5, 0), {
    wall: [walls.flatMap(({ a, b }) => [a.x, a.y, b.x, b.y]), 4],
    delay: [away.map((distance) => distance / furthest), 1],
  });
}

/** The doors and exits while they are still drawn on the photo, and last you. That one is always there, because on some maps people say where they are. */
function dotGeometry({ doors, exits, start, seen }: Floor, seenAt: (p: XY) => XY, look: Look) {
  const dots = [
    ...doors.map(({ at }, i) => ({ seen: seen.doors[i], at, tint: look.found, size: [0, MARK.other], you: 0, square: 0 })),
    ...exits.map(({ place: at, isWayOut }, i) => ({ seen: seen.exits[i], at, tint: isWayOut ? look.wayOut : look.found, size: [0, isWayOut ? MARK.exit : MARK.other], you: 0, square: isWayOut ? 1 : 0 })),
    { seen: seen.start ?? { x: 0, y: 0 }, at: start ?? { x: 0, y: 0 }, tint: look.you, size: [0.9, MARK.you], you: 1, square: 0 },
  ];
  return instances(geometryOf({ position: [[-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3] }, [0, 2, 1, 1, 2, 3]), {
    place: [dots.flatMap(({ seen, at }) => [seenAt(seen), at].flatMap(({ x, y }) => [x, y])), 4],
    tint: [dots.flatMap(({ tint }) => color(tint).toArray()), 3],
    size: [dots.flatMap(({ size }) => size), 2],
    you: [dots.map(({ you }) => you), 1],
    square: [dots.map(({ square }) => square), 1],
  });
}

function photoTexture(photo: ImageBitmap | HTMLImageElement) {
  const texture = new Texture(photo);
  texture.flipY = false;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

function numbers(values: Float32Array, columns: number, rows: number) {
  const texture = new DataTexture(Uint16Array.from(values, (value) => DataUtils.toHalfFloat(value)), columns, rows, RedFormat, HalfFloatType);
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const paperTexture = (light: PaperLight | null) =>
  light ? numbers(Float32Array.from(light.paper), light.columns, light.rows) : numbers(Float32Array.of(1), 1, 1);

function edgeTexture({ outline }: Floor, region: Rect) {
  const rows = Math.round((EDGE_COLUMNS * region.height) / region.width);
  return numbers(measureEdge(outline, region, EDGE_COLUMNS, rows), EDGE_COLUMNS, rows);
}

