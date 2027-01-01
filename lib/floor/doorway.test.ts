import { describe, expect, test } from "vitest";
import { doorwaysOn } from "./doorway";
import type { Wall } from "./types";

const wall = (x1: number, y1: number, x2: number, y2: number): Wall => ({ a: { x: x1, y: y1 }, b: { x: x2, y: y2 } });
/** Someone walks from left to right, along y = 10. */
const way = wall(0, 10, 20, 10);
/** Where the doorways are, and between which two places. */
const on = (walls: Wall[], path = way) => doorwaysOn(path, walls).map(({ along, from, to }) => [along, from.y, to.y].map((value) => Math.round(value * 10) / 10));

describe("doorways on a way", () => {
  test("are between the ends of two walls that stand across it", () => {
    expect(on([wall(8, 0, 8, 9), wall(8, 11, 8, 30)])).toEqual([[8, 9, 11]]);
  });
  test("can have only one wall across, if there's another one right beside the way", () => {
    // As on the hotel sign: the stairwell's upper wall goes on past the doorway.
    expect(on([wall(8, 10.2, 8, 30), wall(7.6, 8, 20, 8)])).toEqual([[8, 8, 10.2]]);
  });
  test("aren't there when a wall stands in the way, or nothing stands on the other side", () => {
    expect(on([wall(8, 0, 8, 30)])).toEqual([]);
    expect(on([wall(8, 0, 8, 9)])).toEqual([]);
    expect(on([wall(8, 0, 8, 9), wall(8, 16, 8, 30)])).toEqual([]);
  });
  test("don't come from walls that run along the way", () => {
    expect(on([wall(0, 9, 20, 9), wall(0, 11, 20, 11)])).toEqual([]);
  });
  test("come in the order someone walks through them", () => {
    const walls = [wall(14, 0, 14, 9), wall(14, 11, 14, 30), wall(4, 0, 4, 9), wall(4, 11, 4, 30)];
    expect(on(walls).map(([along]) => along)).toEqual([4, 14]);
  });
  test("are found from a way that leads through at a slant", () => {
    // As on the apartments sign: the wall is level, and the way goes up to the left.
    const [doorway] = doorwaysOn(wall(33.7, 17.2, 30.5, 12.8), [wall(20, 15.9, 32.4, 15.9), wall(34.7, 15.9, 37, 15.9)]);
    expect([doorway.from, doorway.to].map(({ x }) => x).sort()).toEqual([32.4, 34.7]);
  });
  test("aren't found twice where two walls end at the same place", () => {
    expect(on([wall(8, 0, 8, 9), wall(8, 11, 8, 30), wall(8, 11, 20, 11)])).toEqual([[8, 9, 11]]);
  });
});
