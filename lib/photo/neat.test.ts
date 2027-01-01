import { describe, expect, test } from "vitest";
import type { Wall, XY } from "../floor/types";
import { neaten } from "./neat";
import { readPhoto } from "./read";
import { nearest, pointsOn, sample, share } from "./testing";

const wall = (x1: number, y1: number, x2: number, y2: number): Wall => ({ a: { x: x1, y: y1 }, b: { x: x2, y: y2 } });
const round = (walls: Wall[]) => walls.map(({ a, b }) => [a.x, a.y, b.x, b.y].map((value) => Math.round(value * 100) / 100)).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
/** A room, so that the walls inside have something to stand on. */
const room = [wall(0, 0, 40, 0), wall(40, 0, 40, 30), wall(0, 30, 40, 30), wall(0, 0, 0, 30)];

describe("neaten", () => {
  test("walls that lean a little stand straight, and meet exactly at the corners", () => {
    // Every end sticks out a bit, or stops short.
    const walls = [wall(-0.4, 0.2, 40.5, -0.2), wall(40.2, -0.5, 39.8, 30.4), wall(0.3, 30, 39.6, 30), wall(0, -0.6, 0, 29.5)];
    expect(round(neaten(walls, 1.5))).toEqual(round(room));
  });

  test("pieces of one wall line up, and the doors between them stay open", () => {
    const pieces = [wall(0, 10, 12, 10.2), wall(14, 9.8, 26, 9.9), wall(28, 10.3, 40, 10.2)];
    const hallway = round(neaten([...room, ...pieces], 1.5)).filter(([, y]) => y > 9 && y < 11);
    expect(hallway.map(([from, , to]) => [from, to])).toEqual([[0, 12], [14, 26], [28, 40]]);
    expect(new Set(hallway.flatMap(([, y1, , y2]) => [y1, y2])).size).toBe(1);
  });

  test("where two walls are too close for a room, only the longer one stays", () => {
    const walls = neaten([...room, wall(20, 0, 20, 30), wall(21.1, 5, 21.1, 20), wall(25, 0, 25, 30)], 1.5);
    expect(round(walls).filter(([x]) => x > 1 && x < 39)).toEqual([[20, 0, 20, 30], [25, 0, 25, 30]]);
  });

  test("small loose pieces go, but not the ones that close a room or stand at its wall", () => {
    const walls = neaten([...room, wall(10, 10, 13, 10), wall(20, 0, 20, 3), wall(30, 12, 38, 12)], 1.5);
    expect(round(walls).filter(([x, y]) => x > 1 && x < 39 && y >= 0 && y < 29)).toEqual([[20, 0, 20, 3], [30, 12, 38, 12]]);
  });

  test("a wing that stands at an angle stays as it is", () => {
    const wing = wall(40, 0, 60, 20);
    expect(round(neaten([...room, wing], 1.5))).toContainEqual([40, 0, 60, 20]);
  });

  test("nothing is nothing", () => {
    expect(neaten([], 1.5)).toEqual([]);
  });

  test.each(["hotel", "apartments", "office"] as const)("%s: every wall stands straight and holds on to others", async (id) => {
    const { pixels, photo, sign } = await sample(id);
    const walls = readPhoto(pixels, photo, sign).walls!;
    for (const { a, b } of walls) expect(a.x === b.x || a.y === b.y).toBe(true);
    // Only pieces next to a door end in the open.
    const ends = walls.flatMap((one) => [one.a, one.b].map((end): [Wall, XY] => [one, end]));
    const meets = ([own, end]: [Wall, XY]) => nearest(walls.filter((other) => other !== own), end) < 0.01;
    expect(share(ends, meets)).toBeGreaterThan(0.55);
    expect(walls.length).toBeGreaterThan(50);
    expect(pointsOn(walls).every(({ x, y }) => x > -3 && y > -3 && x < 103 && y < 103)).toBe(true);
  });
});
