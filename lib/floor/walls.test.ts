import { describe, expect, test } from "vitest";
import { ALL } from "../sign/fixtures/readings";
import { distance, type Hallway } from "./geometry";
import { move, straighten, toPixels } from "./straighten";
import { isClear } from "./testing";
import { tidy } from "./tidy";
import type { Wall, XY } from "./types";
import { wallsAlong, wallsBetween } from "./walls";

/** Hallways between named points, like "A-B B-C". */
function hallways(points: Record<string, [number, number]>, pairs: string): Hallway[] {
  const at = (id: string) => ({ x: points[id][0], y: points[id][1] });
  return pairs.split(" ").map((pair) => {
    const [from, to] = pair.split("-");
    return { from, to, a: at(from), b: at(to) };
  });
}
const total = (walls: Wall[]) => walls.reduce((sum, { a, b }) => sum + distance(a, b), 0);
const isFree = (walls: Wall[], line: Wall) => isClear(walls, line, 0.3, -0.3);
const touches = (walls: Wall[], p: XY) => walls.some(({ a, b }) => {
  const length = distance(a, b);
  return Math.abs(distance(a, p) + distance(p, b) - length) < 1e-6;
});
const ends = (...ids: string[]) => new Set(ids);

describe("wallsAlong", () => {
  test("puts a closed box around one hallway", () => {
    const walls = wallsAlong(hallways({ A: [0, 0], B: [10, 0] }, "A-B"), 1, ends("A", "B"));
    expect(walls).toHaveLength(4);
    expect(total(walls)).toBeCloseTo(24);
  });

  test("leaves room to stand where a hallway just ends", () => {
    const walls = wallsAlong(hallways({ A: [0, 0], B: [10, 0] }, "A-B"), 1, ends("A"));
    expect(touches(walls, { x: 0, y: 0 })).toBe(true);
    expect(touches(walls, { x: 10, y: 0 })).toBe(false);
  });

  test("goes around a corner without a gap or a wall across", () => {
    const corner = hallways({ A: [0, 0], B: [10, 0], C: [10, 10] }, "A-B B-C");
    const walls = wallsAlong(corner, 1, ends("A", "C"));
    expect(total(walls)).toBeCloseTo(44);
    expect(touches(walls, { x: 11, y: -1 })).toBe(true);
    expect(touches(walls, { x: 9, y: 1 })).toBe(true);
    for (const line of corner) expect(isFree(walls, line)).toBe(true);
  });

  test.each([20, 45, 70])("closes a bend of %i degrees cleanly", (degrees) => {
    const angle = (degrees * Math.PI) / 180;
    const bend = hallways({ A: [0, 0], B: [20, 0], C: [20 + 20 * Math.cos(angle), 20 * Math.sin(angle)] }, "A-B B-C");
    const walls = wallsAlong(bend, 1, ends("A", "C"));
    // The outer wall is as much longer as the inner one is shorter.
    expect(total(walls)).toBeCloseTo(84);
    for (const line of bend) expect(isFree(walls, line)).toBe(true);
  });

  test("opens into side hallways", () => {
    const branches = hallways({ A: [0, 0], J: [10, 0], B: [20, 0], C: [10, 10] }, "A-J J-B J-C");
    const walls = wallsAlong(branches, 1, ends("A", "B", "C"));
    expect(total(walls)).toBeCloseTo(62);
    for (const line of branches) expect(isFree(walls, line)).toBe(true);
  });

  // Exit B in the apartments: out along one hallway and back along the next. Without the wall it makes no sense.
  test("keeps one wall between two hallways that run side by side", () => {
    const lanes = hallways({ A: [0, 0], B: [30, 0], C: [30, 2], D: [8, 2] }, "A-B B-C C-D");
    const walls = wallsAlong(lanes, 1.5, ends("A", "D"));
    const between = walls.filter(({ a, b }) => Math.abs(a.y - 1) < 0.01 && Math.abs(b.y - 1) < 0.01);
    expect(between).toHaveLength(1);
    expect(total(between)).toBeGreaterThan(20);
    for (const line of lanes) expect(isFree(walls, line)).toBe(true);
  });

  test("treats a hallway that was read twice as one", () => {
    const once = wallsAlong(hallways({ A: [0, 0], B: [30, 0] }, "A-B"), 1.5, ends("A", "B"));
    const twice = wallsAlong(hallways({ A: [0, 0], B: [30, 0], C: [0, 0.4], D: [30, 0.4] }, "A-B C-D"), 1.5, ends("A", "B", "C", "D"));
    expect(twice.filter(({ a, b }) => Math.abs(a.y - b.y) < 0.01)).toHaveLength(2);
    expect(Math.abs(total(twice) - total(once))).toBeLessThan(2);
  });

  test("doesn't break on two places at the same spot", () => {
    const walls = wallsAlong(hallways({ A: [0, 0], B: [10, 0], C: [10, 0] }, "A-B B-C"), 1, ends("A", "C"));
    expect(walls.every(({ a, b }) => [a.x, a.y, b.x, b.y].every(Number.isFinite))).toBe(true);
    expect(isFree(walls, { a: { x: 0, y: 0 }, b: { x: 10, y: 0 } })).toBe(true);
  });

  test.each(ALL)("$name: no wall stands in a hallway", ({ sign, size }) => {
    const { toFloor } = straighten(sign.mapCorners, size);
    const places = tidy(
      new Map(sign.nodes.map(({ id, point }) => [id, move(toFloor, toPixels(point, size))])),
      sign.edges.map(({ from, to }) => [from, to]),
    );
    const lines = sign.edges.map(({ from, to }) => ({ from, to, a: places.get(from)!, b: places.get(to)! }));
    const closed = new Set(sign.nodes.filter(({ kind }) => !["junction", "corner", "deadend"].includes(kind)).map(({ id }) => id));
    const walls = wallsAlong(lines, 1.5, closed);
    expect(walls.length).toBeGreaterThan(sign.edges.length);
    for (const line of lines) expect(isFree(walls, line)).toBe(true);
  });
});

describe("wallsBetween", () => {
  // Out along the top, around the end, and back along the bottom to E.
  const lanes = hallways({ A: [0, 10], B: [40, 10], C: [40, 12.4], E: [15, 12.4] }, "A-B B-C C-E");
  const between = (lanes: Hallway[], walls: Wall[]) =>
    wallsBetween(lanes, walls, 0.8).map(({ a, b }) => [a.x, a.y, b.x, b.y].map((value) => Math.round(value * 1000) / 1000));

  test("goes on with a printed wall that stops halfway between two lanes, but leaves the way around open", () => {
    const printed = { a: { x: 12, y: 11.4 }, b: { x: 28, y: 11.4 } };
    const upright = { a: { x: 20, y: 0 }, b: { x: 20, y: 9 } };
    expect(between(lanes, [upright, printed])).toEqual([[28, 11.4, 39.2, 11.4]]);
    for (const lane of lanes) expect(isFree(wallsBetween(lanes, [printed], 0.8), lane)).toBe(true);
  });

  test("fills the gap between two printed pieces", () => {
    const pieces = [{ a: { x: 12, y: 11.4 }, b: { x: 28, y: 11.4 } }, { a: { x: 39.5, y: 11.4 }, b: { x: 32, y: 11.4 } }];
    expect(between(lanes, pieces)).toEqual([[28, 11.4, 32, 11.4]]);
  });

  test("puts one in the middle where nothing is printed", () => {
    expect(between(lanes, [])).toEqual([[15, 11.2, 39.2, 11.2]]);
  });

  test("is nothing for hallways with rooms between them, one that was read twice, or a single one", () => {
    const apart = (y: number) => hallways({ A: [0, 10], B: [40, 10], C: [0, y], D: [40, y] }, "A-B C-D");
    expect(between(apart(16), [])).toEqual([]);
    expect(between(apart(10.6), [])).toEqual([]);
    expect(between(lanes.slice(0, 1), [])).toEqual([]);
  });
});
