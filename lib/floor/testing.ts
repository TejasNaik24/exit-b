import { readFileSync } from "node:fs";
import { SAMPLES } from "../samples";
import { ALL } from "../sign/fixtures/readings";
import type { Sign } from "../sign/schema";
import { boxAlong, cut, distance } from "./geometry";
import type { Picture, Size, Wall, XY } from "./types";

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
