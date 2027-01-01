import { describe, expect, test } from "vitest";
import type { XYZ } from "../floor/types";
import { compare, degreesApart, DEGREES, distanceToLine, endsOf, groupLinked, partOf, pointOn, touches, type Bar } from "./geometry";

const bar = (x: number, y: number, length: number, degrees: number, thickness = 2): Bar => ({
  x, y, length, thickness, angle: degrees * DEGREES, ink: [1, 1, 1] as XYZ,
});

describe("geometry", () => {
  test("lines have no front or back", () => {
    expect(degreesApart(0, 180 * DEGREES)).toBeCloseTo(0);
    expect(degreesApart(-85 * DEGREES, 85 * DEGREES)).toBeCloseTo(10);
    expect(degreesApart(30 * DEGREES, 120 * DEGREES)).toBeCloseTo(90);
  });

  test("a part of a bar stays on it", () => {
    const half = partOf(bar(10, 20, 100, 90), 0, 50);
    expect(half.length).toBe(50);
    expect(half.x).toBeCloseTo(10);
    expect(half.y).toBeCloseTo(45);
    expect(endsOf(half).b.y).toBeCloseTo(70);
  });

  test("says where a second bar lies along the first", () => {
    const { from, to, beside, overlap } = compare(bar(0, 0, 100, 0), bar(60, 5, 40, 0));
    expect([from, to, beside, overlap].map(Math.round)).toEqual([40, 80, 5, 10]);
  });

  test("measures to the nearest place of a line", () => {
    expect(distanceToLine({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBeCloseTo(3);
    expect(distanceToLine({ x: -3, y: 4 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBeCloseTo(5);
    expect(distanceToLine({ x: 1, y: 1 }, { x: 0, y: 0 }, { x: 0, y: 0 })).toBeCloseTo(Math.SQRT2);
  });

  test("bars touch when they cross or come close enough", () => {
    expect(touches(bar(0, 0, 100, 0), bar(0, 0, 100, 90), 0)).toBe(true);
    expect(touches(bar(0, 0, 100, 0), bar(0, 12, 20, 90), 0)).toBe(true); // 2 apart, and both are 2 thick.
    expect(touches(bar(0, 0, 100, 0), bar(0, 15, 20, 90), 0)).toBe(false);
    expect(touches(bar(0, 0, 100, 0), bar(0, 15, 20, 90), 4)).toBe(true);
    expect(pointOn(bar(0, 0, 100, 0), 50)).toEqual({ x: 50, y: 0 });
  });

  test("groups things that are linked through others", () => {
    const groups = groupLinked([1, 2, 10, 3, 11, 20], (p, q) => Math.abs(p - q) === 1);
    expect(groups).toEqual([[1, 2, 3], [10, 11], [20]]);
  });
});
