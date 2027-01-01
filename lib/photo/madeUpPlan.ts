import { move, straighten } from "../floor/straighten";
import type { Size, Straight, Wall, XY } from "../floor/types";
import type { Point, Sign } from "../sign/schema";
import { testSign } from "../sign/testFloor";
import type { Pixels } from "./pixels";

// A small building drawn in code and photographed at an angle, in uneven light. Only for tests.
//
//   +----+----+----+----+----+----+----+----+
//   |    |    |    |    |    |    |    |    |       Everything in floor units. The building is 80 x 40.
//   +-  -+-  -+-  -+-  -+-  -+-  -+-  -+-  -+
//   E1            *     J1                  E2      The red route runs from * to E2.
//   +-  -+-  -+-  -+-  -+-  -+-  -+-  -+-  -+
//   |    |    |    |    |    | == |    |    |       One room has stairs.
//   +----+----+----+----+----+----+----+----+
//                                +-----------+
//                                |  Legend   |      The legend has a frame and text. The whole page has a frame, too.
//                                +-----------+

export const PHOTO: Size = { width: 1600, height: 1000 };
const HALLWAY = { middle: 24, half: 2 };
const [LEFT, RIGHT, TOP, BOTTOM] = [4, 84, 4, 44];
const ROOM = 10;
const OPENING = 2.4;
const DOTS = 20; // Dots for each floor unit in the drawing.

export const LEGEND = { left: 58, top: 47.5, right: 96, bottom: 56 };
export const STAIRS = { left: 56, top: 30, right: 62, bottom: 37 };
export const START: XY = { x: 30, y: 24 };

const rooms = Array.from({ length: (RIGHT - LEFT) / ROOM }, (_, i) => LEFT + i * ROOM);

/** The middle of each door opening. */
export const DOORS: XY[] = [HALLWAY.middle - HALLWAY.half, HALLWAY.middle + HALLWAY.half].flatMap((y) =>
  rooms.map((x) => ({ x: x + ROOM / 2, y })),
);

/** The middle of each room. */
export const ROOMS: XY[] = [13, 35].flatMap((y) => rooms.map((x) => ({ x: x + ROOM / 2, y })));

const wall = (x1: number, y1: number, x2: number, y2: number): Wall => ({ a: { x: x1, y: y1 }, b: { x: x2, y: y2 } });

const outerWalls = [
  wall(LEFT, TOP, RIGHT, TOP),
  wall(LEFT, BOTTOM, RIGHT, BOTTOM),
  ...[LEFT, RIGHT].flatMap((x) => [wall(x, TOP, x, HALLWAY.middle - HALLWAY.half), wall(x, HALLWAY.middle + HALLWAY.half, x, BOTTOM)]),
];
const innerWalls = [
  ...rooms.slice(1).flatMap((x) => [wall(x, TOP, x, HALLWAY.middle - HALLWAY.half), wall(x, HALLWAY.middle + HALLWAY.half, x, BOTTOM)]),
  ...DOORS.flatMap(({ x, y }) => [wall(x - ROOM / 2, y, x - OPENING / 2, y), wall(x + OPENING / 2, y, x + ROOM / 2, y)]),
];

type Options = {
  /** Leave out the outer walls, so that every room is open to the outside. */
  isOpen?: boolean;
  /** White lines on black. */
  isInverted?: boolean;
  /** How far Gemini puts the top left corner from where it is, in floor units. */
  slip?: XY;
};

export type MadeUpPlan = { pixels: Pixels; sign: Sign; straight: Straight; walls: Wall[] };

export function drawPlan({ isOpen = false, isInverted = false, slip = { x: 0, y: 0 } }: Options = {}): MadeUpPlan {
  // What a phone camera sees of a sheet of 100 x 60, turned to the left and tilted back.
  const corners = { topLeft: [168, 169], topRight: [86, 930], bottomRight: [893, 893], bottomLeft: [776, 213] } satisfies Sign["mapCorners"];
  const straight = straighten(corners, PHOTO);
  const walls = isOpen ? innerWalls : [...outerWalls, ...innerWalls];
  const drawing = draw(walls, straight, isInverted ? INVERTED : COLORS);

  const data = new Uint8ClampedArray(PHOTO.width * PHOTO.height * 4);
  const grain = randomly(7);
  for (let y = 0; y < PHOTO.height; y++) {
    for (let x = 0; x < PHOTO.width; x++) {
      const light = lightAt({ x, y });
      const color = drawing.colorAt(move(straight.toFloor, { x: x + 0.5, y: y + 0.5 }));
      const i = (y * PHOTO.width + x) * 4;
      for (let c = 0; c < 3; c++) data[i + c] = color[c] * light + (grain() - 0.5) * 6;
      data[i + 3] = 255;
    }
  }

  const point = (p: XY): Point => {
    const { x, y } = move(straight.toPhoto, p);
    return [(y / PHOTO.height) * 1000, (x / PHOTO.width) * 1000];
  };
  const slipped = point(slip);
  const sign = testSign({
    mapCorners: { ...corners, topLeft: slipped },
    youAreHere: point(START),
    nodes: [
      { id: "E1", point: point({ x: LEFT, y: 24 }), kind: "exit", label: null, needsStairs: false },
      { id: "J1", point: point({ x: 44, y: 24 }), kind: "junction", label: null, needsStairs: null },
      { id: "E2", point: point({ x: RIGHT, y: 24 }), kind: "exit", label: null, needsStairs: false },
    ],
    edges: [{ from: "E1", to: "J1" }, { from: "J1", to: "E2" }],
    doors: DOORS.map((door) => ({ point: point(door), label: null, edge: null })),
    printedRoutes: [],
  });
  return { pixels: { ...PHOTO, data }, sign, straight, walls };
}

/** Darker to the right, with a bright spot from a lamp. */
export function lightAt({ x, y }: XY): number {
  const lamp = Math.exp(-((x - 500) ** 2 + (y - 300) ** 2) / 90_000);
  return 0.9 - (0.35 * x) / PHOTO.width - (0.1 * y) / PHOTO.height + 0.1 * lamp;
}

type Color = [number, number, number];
/** Paper, ink and route. */
const COLORS: Color[] = [[240, 238, 232], [45, 45, 50], [215, 35, 40]];
const INVERTED: Color[] = [[38, 38, 44], [235, 235, 230], [215, 35, 40]];

function draw(walls: Wall[], { width, depth }: Straight, colors: Color[]) {
  const size = { width: Math.round(width * DOTS), height: Math.round(depth * DOTS) };
  const dots = new Uint8Array(size.width * size.height); // 0 paper, 1 ink, 2 route.
  const fill = (x1: number, y1: number, x2: number, y2: number, ink: number) => {
    const [fromX, toX] = [Math.min(x1, x2), Math.max(x1, x2)].map((x) => Math.round(x * DOTS));
    const [fromY, toY] = [Math.min(y1, y2), Math.max(y1, y2)].map((y) => Math.round(y * DOTS));
    for (let y = Math.max(0, fromY); y < Math.min(size.height, toY); y++) {
      dots.fill(ink, y * size.width + Math.max(0, fromX), y * size.width + Math.min(size.width, toX));
    }
  };
  const line = ({ a, b }: Wall, thickness: number, ink = 1) => {
    const half = thickness / 2;
    fill(Math.min(a.x, b.x) - half, Math.min(a.y, b.y) - half, Math.max(a.x, b.x) + half, Math.max(a.y, b.y) + half, ink);
  };
  const box = (left: number, top: number, right: number, bottom: number, thickness: number) => {
    line(wall(left, top, right, top), thickness);
    line(wall(left, bottom, right, bottom), thickness);
    line(wall(left, top, left, bottom), thickness);
    line(wall(right, top, right, bottom), thickness);
  };
  /** Short strokes side by side, like a word. */
  const random = randomly(3);
  const text = (x: number, y: number, letters: number, height: number) => {
    for (let i = 0; i < letters; i++) {
      const left = x + i * height * 0.75;
      line(wall(left, y, left, y + height), 0.15);
      const bar = y + Math.floor(random() * 3) * (height / 2);
      line(wall(left, bar, left + height * 0.5, bar), 0.15);
    }
  };

  for (const each of walls) line(each, 0.5);
  for (let y = STAIRS.top; y <= STAIRS.bottom; y += 0.8) line(wall(STAIRS.left, y, STAIRS.right, y), 0.2);
  for (const room of ROOMS) text(room.x - 1.5, room.y - 7, 4, 1.1);
  box(1, 1, width - 1, depth - 1, 0.2);
  box(LEGEND.left, LEGEND.top, LEGEND.right, LEGEND.bottom, 0.2);
  for (const y of [49, 51.5, 54]) text(LEGEND.left + 2, y, 30, 1);
  line({ a: START, b: { x: RIGHT - 1.5, y: 24 } }, 0.7, 2);
  return {
    colorAt({ x, y }: XY): Color {
      const sum: Color = [0, 0, 0];
      // The average of a few dots around the place, which softens the edges like a camera does.
      for (const dx of [-0.03, 0.03]) {
        for (const dy of [-0.03, 0.03]) {
          const [column, row] = [Math.floor((x + dx) * DOTS), Math.floor((y + dy) * DOTS)];
          const isInside = column >= 0 && row >= 0 && column < size.width && row < size.height;
          const color = colors[isInside ? dots[row * size.width + column] : 0];
          for (let c = 0; c < 3; c++) sum[c] += color[c] / 4;
        }
      }
      return sum;
    },
  };
}

/** Numbers from 0 to 1 that look random and are the same every time. */
export function randomly(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296;
    return state / 4_294_967_296;
  };
}
