import { move } from "../floor/straighten";
import type { Matrix, Size, Straight, XY } from "../floor/types";
import type { Sign } from "../sign/schema";
import type { Hallway } from "./geometry";
import { warp, type Pixels } from "./pixels";

// The map seen straight from above, as pixels: 10 for each floor unit, with a margin around it.

export const PER_UNIT = 10;
export const MARGIN = 4; // Floor units. Exits and their walls can lie a bit outside the corners Gemini gives.

export const toSheet = ({ x, y }: XY): XY => ({ x: (x + MARGIN) * PER_UNIT, y: (y + MARGIN) * PER_UNIT });
export const toFloor = ({ x, y }: XY): XY => ({ x: x / PER_UNIT - MARGIN, y: y / PER_UNIT - MARGIN });

/** `perUnit` can be smaller for a quick look. */
export function drawSheet(pixels: Pixels, photo: Size, { toPhoto, width, depth }: Straight, perUnit = PER_UNIT): Pixels {
  const scale = pixels.width / photo.width;
  const toUnits: Matrix = [1 / perUnit, 0, -MARGIN, 0, 1 / perUnit, -MARGIN, 0, 0, 1];
  const toPixels: Matrix = [scale, 0, 0, 0, scale, 0, 0, 0, 1];
  const [columns, rows] = [width, depth].map((side) => Math.round((side + 2 * MARGIN) * perUnit));
  return warp(pixels, columns, rows, multiply(toPixels, multiply(toPhoto, toUnits)));
}

/** The matrix that does `second` and then `first`. */
function multiply(first: Matrix, second: Matrix): Matrix {
  return first.map((_, i) => {
    const [row, column] = [Math.floor(i / 3) * 3, i % 3];
    return first[row] * second[column] + first[row + 1] * second[column + 3] + first[row + 2] * second[column + 6];
  });
}

const LEADS_OUT = new Set<Sign["nodes"][number]["kind"]>(["exit", "stairs", "elevator", "refuge"]);

/** The hallways of the reading on the sheet, without ones too short to have a direction. */
export function hallwaysOn(sign: Sign, photo: Size, { toFloor: onFloor }: Straight): Hallway[] {
  const nodes = new Map(sign.nodes.map((node) => [node.id, node]));
  return sign.edges.flatMap(({ from, to }) => {
    const ends = [nodes.get(from)!, nodes.get(to)!];
    const [a, b] = ends.map(({ point: [y, x] }) => toSheet(move(onFloor, { x: (x / 1000) * photo.width, y: (y / 1000) * photo.height })));
    const [length, angle] = [Math.hypot(b.x - a.x, b.y - a.y), Math.atan2(b.y - a.y, b.x - a.x)];
    const leadsOut = ends.map(({ kind }) => LEADS_OUT.has(kind)) as [boolean, boolean];
    return length > 2 ? [{ from: a, to: b, length, angle, leadsOut }] : [];
  });
}
