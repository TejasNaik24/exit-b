import { describe, expect, test } from "vitest";
import { boxAlong, cut, fromLine, type Box } from "./geometry";
import type { Wall } from "./types";

const wall = (ax: number, ay: number, bx: number, by: number): Wall => ({ a: { x: ax, y: ay }, b: { x: bx, y: by } });
const round = (walls: Wall[]) =>
  walls.map(({ a, b }) => [a.x, a.y, b.x, b.y].map((value) => Math.round(value * 1000) / 1000 || 0));

describe("fromLine", () => {
  test("says how far along and how far to the right", () => {
    // Walking right with y pointing down, the right hand side is further down.
    const near = (along: number, right: number) => ({ along: expect.closeTo(along), right: expect.closeTo(right) });
    expect(fromLine({ x: 3, y: 2 }, wall(0, 0, 10, 0))).toEqual(near(3, 2));
    expect(fromLine({ x: -1, y: -2 }, wall(0, 0, 10, 0))).toEqual(near(-1, -2));
    expect(fromLine({ x: 2, y: 5 }, wall(0, 0, 0, 10))).toEqual(near(5, -2));
  });

  test("doesn't break on a line without length", () => {
    const { along, right } = fromLine({ x: 3, y: 4 }, wall(0, 0, 0, 0));
    expect(Number.isFinite(along) && Number.isFinite(right)).toBe(true);
  });
});

describe("cut", () => {
  const box: Box = { at: { x: 0, y: 0 }, angle: 0, from: 2, to: 4, left: 1, right: 1 };

  test("takes the part inside a box out of a wall", () => {
    expect(round(cut(wall(0, 0, 10, 0), box))).toEqual([[0, 0, 2, 0], [4, 0, 10, 0]]);
    expect(round(cut(wall(3, -5, 3, 5), box))).toEqual([[3, -5, 3, -1], [3, 1, 3, 5]]);
    expect(round(cut(wall(3, 0, 10, 0), box))).toEqual([[4, 0, 10, 0]]);
    expect(cut(wall(2.5, 0, 3.5, 0.5), box)).toEqual([]);
  });

  test("leaves a wall that misses the box, or only touches its edge", () => {
    for (const away of [wall(0, 2, 10, 2), wall(5, -5, 5, 5), wall(0, 1, 10, 1), wall(2, -5, 2, 5)]) {
      expect(cut(away, box)).toEqual([away]);
    }
  });

  test("works at any angle", () => {
    const slanted = boxAlong(wall(0, 0, 10, 10), 1);
    const [before, after] = cut(wall(0, 10, 10, 0), slanted);
    expect(Math.hypot(before.b.x - 5, before.b.y - 5)).toBeCloseTo(1);
    expect(Math.hypot(after.a.x - 5, after.a.y - 5)).toBeCloseTo(1);
  });
});
