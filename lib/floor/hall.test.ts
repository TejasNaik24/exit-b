import { describe, expect, test } from "vitest";
import { buildFloor } from "./build";
import { firstWall } from "./doors";
import { distance, mix } from "./geometry";
import { type Hall, hallsOf } from "./hall";
import { INPUTS } from "./testing";
import type { Floor, Wall, XY } from "./types";

const wall = (x1: number, y1: number, x2: number, y2: number): Wall => ({ a: { x: x1, y: y1 }, b: { x: x2, y: y2 } });
const floorWith = (more: Partial<Floor>) => ({ hallways: [], walls: [], doors: [], exits: [], halfWidth: 2, ...more }) as unknown as Floor;
const hallway = (from: string, to: string, a: [number, number], b: [number, number]) => ({ from, to, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] } });
/** The smallest box around it, as left, top, right and bottom. */
const boxOf = (halls: Hall[]) => {
  const points = halls.flat(2);
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map((value) => Math.round(value * 100) / 100);
};
const isIn = (p: XY, halls: Hall[]) => halls.some((hall) => hall.slice(1).some(([left, right], i) => {
  const corners = [hall[i][0], hall[i][1], right, left];
  const sides = corners.map((a, k) => {
    const b = corners[(k + 1) % 4];
    return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  });
  return sides.every((side) => side >= -1e-6) || sides.every((side) => side <= 1e-6);
}));

describe("the floor of a hallway", () => {
  const around = [wall(0, 0, 8, 0), wall(12, 0, 20, 0), wall(0, 3.5, 20, 3.5), wall(0, 0, 0, 3.5), wall(20, 0, 20, 3.5)];

  test("goes from wall to wall, and not through a door", () => {
    const doors = [{ at: { x: 10, y: 0 }, angle: 0, width: 2.4, isPrinted: true }];
    const halls = hallsOf(floorWith({ hallways: [hallway("A", "B", [1, 2], [19, 2])], walls: around, doors }));
    expect(boxOf(halls)).toEqual([0, 0, 20, 3.5]);
  });

  test("is as wide as usual where no wall is", () => {
    expect(boxOf(hallsOf(floorWith({ hallways: [hallway("A", "B", [1, 2], [19, 2])] })))).toEqual([1, 0, 19, 4]);
  });

  test("fills the corner between two hallways", () => {
    const halls = hallsOf(floorWith({ hallways: [hallway("A", "C", [0, 0], [10, 0]), hallway("C", "B", [10, 0], [10, 10])] }));
    expect(isIn({ x: 11.9, y: -1.9 }, halls)).toBe(true);
    expect(isIn({ x: 7.9, y: 2.1 }, halls)).toBe(false);
  });

  test("fills the lobby where a short one ends, but not the room behind a long one's wall", () => {
    const lobby = [wall(6, 2, 6, 16), wall(14, 2, 14, 16), wall(6, 16, 14, 16)];
    const short = hallsOf(floorWith({ hallways: [hallway("A", "C", [0, 0], [10, 0]), hallway("C", "B", [10, 0], [20, 0]), hallway("C", "D", [10, 0], [10, 8])], walls: lobby }));
    for (const at of [{ x: 6.2, y: 6 }, { x: 13.8, y: 6 }, { x: 10, y: 15.8 }]) expect(isIn(at, short)).toBe(true);
    const long = hallsOf(floorWith({ hallways: [hallway("A", "B", [0, 0], [40, 0])], walls: [wall(0, 5, 40, 5), wall(0, -5, 40, -5)] }));
    expect(boxOf(long)).toEqual([0, -2, 40, 2]);
  });

  test("ends at the door to the stairs", () => {
    const exit = { id: "E", at: { x: 15, y: 0 }, place: { x: 18, y: 4 }, corners: [{ x: 18, y: 0 }], angle: 0, width: 2 };
    const halls = hallsOf(floorWith({ hallways: [hallway("A", "E", [0, 0], [18, 4])], exits: [exit] as unknown as Floor["exits"] }));
    expect(boxOf(halls)).toEqual([0, -2, 15, 2]);
  });
});

test.each(INPUTS)("$name: every hallway has a floor, and none of it lies behind a wall", ({ sign, size, picture }) => {
  const floor = buildFloor(sign, size, picture);
  const halls = hallsOf(floor);
  expect(halls.length).toBeGreaterThan(0);
  for (const point of halls.flat(2)) expect(Number.isFinite(point.x + point.y)).toBe(true);
  // Its two ends lie right on a wall, so they don't count here.
  for (const [left, right] of halls.flatMap((hall) => hall.slice(1, -1))) {
    const middle = mix(left, right, 0.5);
    for (const edge of [left, right]) {
      const far = distance(middle, edge);
      expect(far).toBeLessThanOrEqual(3 * floor.halfWidth + 0.01);
      if (far > 0.2) expect(firstWall(middle, Math.atan2(edge.y - middle.y, edge.x - middle.x), floor.walls, far - 0.1, 0.1)).toBeNull();
    }
  }
  // Wherever someone walks, they walk on it. Only the stairs behind a door have their own floor.
  const stairs = floor.exits.filter(({ at, place }) => distance(at, place) > 0.01).map(({ id }) => id);
  for (const { from, to, a, b } of floor.hallways) {
    if (stairs.includes(from) || stairs.includes(to)) continue;
    for (const share of [0.1, 0.5, 0.9]) expect(isIn(mix(a, b, share), halls), `${from} to ${to}`).toBe(true);
  }
});
