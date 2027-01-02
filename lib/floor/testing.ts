import { readFileSync } from "node:fs";
import { SAMPLES } from "../samples";
import { rowsOf } from "../sign/fixtures/crop";
import { ALL } from "../sign/fixtures/readings";
import type { Sign } from "../sign/schema";
import { boxAlong, cut, distance } from "./geometry";
import { move } from "./straighten";
import type { Picture, Size, Straight, Wall, XY } from "./types";

// Helpers for the tests in this folder.

type Input = { name: string; sign: Sign; size: Size; picture: Picture | null };

const inSample = (id: string, file: string) => JSON.parse(readFileSync(`public/samples/${id}/${file}`, "utf8"));

/** The three samples, with the walls that are printed on them. */
export const SAMPLE_INPUTS: Input[] = SAMPLES.map(({ id, photo }) => {
  const size = { width: photo.width, height: photo.height };
  return { name: `sample/${id}`, sign: inSample(id, "reading.json"), size, picture: inSample(id, "picture.json") };
});

/** Every saved reading without printed walls, and the samples with them. */
export const INPUTS: Input[] = [...ALL.map(({ name, sign, size }) => ({ name, sign, size, picture: null })), ...SAMPLE_INPUTS];

/** A sign made of points [x, y] from 0 to 1000 and hallways like "A-B". Use it with a photo of 1600 x 1000. */
export function signWith(
  points: Record<string, [number, number]>,
  hallways: string,
  { exits = [], you = null, printed = [] }: { exits?: string[]; you?: [number, number] | null; printed?: string[][] } = {},
): Sign {
  return {
    isEvacuationMap: true,
    floorLabel: null,
    mapCorners: null,
    youAreHere: you && [you[1], you[0]],
    insideRoom: null,
    nodes: Object.entries(points).map(([id, [x, y]]) => {
      return { id, point: [y, x], kind: exits.includes(id) ? "exit" : "junction", label: null, needsStairs: null };
    }),
    edges: hallways.split(" ").map((pair) => ({ from: pair.split("-")[0], to: pair.split("-")[1] })),
    doors: [],
    printedRoutes: printed.map((nodeIds) => ({ label: null, nodeIds })),
    unsure: [],
    warnings: [],
    dropped: { doors: 0, printedRoutes: [] },
  };
}

export const SIZE = { width: 1600, height: 1000 };

/** No wall comes closer to this line than `side`. */
export const isClear = (walls: Wall[], line: Wall, side: number, longer = 0) =>
  walls.every((wall) => {
    const left = cut(wall, boxAlong(line, side, longer)).reduce((sum, { a, b }) => sum + distance(a, b), 0);
    return left > distance(wall.a, wall.b) - 1e-6;
  });

/** The closest two lines get to each other. */
export function gapBetween(p: XY[], q: XY[]) {
  const toLine = (point: XY, line: XY[]) =>
    Math.min(...line.slice(1).map((b, i) => {
      const a = line[i];
      const size = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
      const t = size === 0 ? 0 : Math.min(1, Math.max(0, ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / size));
      return distance(point, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }));
  return Math.min(...p.map((point) => toLine(point, q)), ...q.map((point) => toLine(point, p)));
}

/** Where the number of each room is printed on the hotel's sign, measured by hand like the doors below. */
export const HOTEL_NUMBERS: Record<string, [number, number]> = {
  302: [306, 351],
  304: [349, 348],
  306: [392, 346],
  308: [435, 343],
  310: [478, 340],
  312: [521, 338],
  314: [565, 335],
  316: [607, 333],
  318: [651, 331],
  320: [697, 329],
  301: [317, 576],
  303: [358, 573],
  305: [399, 570],
  307: [440, 567],
  309: [482, 565],
  311: [524, 562],
  322: [812, 269],
  324: [808, 357],
  326: [805, 450],
  328: [801, 542],
  330: [797, 638],
  332: [792, 727],
  334: [788, 806],
  336: [784, 878],
  333: [665, 730],
  335: [663, 811],
};

/**
 * The doors on the hotel's sign, measured by hand: the middle of each gap in the wall,
 * in thousandths of the photo from the left and from the top.
 */
export const HOTEL_DOORS: Record<string, [number, number]> = {
  302: [322, 440],
  304: [340, 438],
  306: [383, 434],
  308: [449, 431],
  310: [467, 429],
  312: [510, 427],
  314: [577, 425],
  316: [595, 422],
  318: [662, 419],
  320: [680, 417],
  301: [325, 489],
  303: [342, 488],
  305: [384, 486],
  307: [451, 483],
  309: [468, 481],
  311: [535, 477],
  322: [751, 298],
  324: [750, 376],
  326: [749, 422],
  328: [745, 566],
  330: [743, 624],
  332: [737, 757],
  334: [735, 796],
  336: [733, 862],
  333: [711, 752],
  335: [709, 831],
};

/** A place of the hotel's photo on its floor. */
export const inHotel = ([x, y]: [number, number], { straight }: { straight: Straight }, size: Size): XY =>
  move(straight.toFloor, { x: (x / 1000) * size.width, y: (y / 1000) * 900 - rowsOf("hotel", 900).from });
