import { describe, expect, test } from "vitest";
import { ribbon } from "./ribbon";

const sidesOf = (all: Float32Array, i: number) => [all[i * 2], all[i * 2 + 1]];

describe("ribbon", () => {
  test("has two edges, one to each side", () => {
    const { tidy, tidySide, edge, walked, index } = ribbon([{ points: [{ x: 0, y: 0 }, { x: 10, y: 0 }], walked: [0, 10] }]);
    expect([...tidy]).toEqual([0, 0, 0, 0, 10, 0, 10, 0]);
    // Walking to the right, the right hand side is down.
    for (let i = 0; i < 4; i++) expect(sidesOf(tidySide, i)).toEqual([expect.closeTo(0), 1]);
    expect([...edge]).toEqual([-1, 1, -1, 1]);
    expect([...walked]).toEqual([0, 0, 10, 10]);
    expect([...index]).toHaveLength(6);
  });

  test("keeps its width around a corner", () => {
    const { tidySide } = ribbon([{ points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], walked: [0, 10, 20] }]);
    // The corner's edge is where the edges of both pieces meet.
    expect(sidesOf(tidySide, 2)).toEqual([expect.closeTo(-1), expect.closeTo(1)]);
  });

  test("survives points that are the same", () => {
    const { tidySide, seenSide } = ribbon([{
      points: [{ x: 5, y: 5 }, { x: 5, y: 5 }, { x: 5, y: 9 }],
      seen: [{ x: 1, y: 5 }, { x: 5, y: 5 }, { x: 5, y: 9 }],
      walked: [0, 0, 4],
    }]);
    for (const value of [...tidySide, ...seenSide]) expect(Number.isFinite(value)).toBe(true);
    expect(sidesOf(tidySide, 0)).toEqual([-1, expect.closeTo(0)]);
    expect(sidesOf(seenSide, 0)).toEqual([expect.closeTo(0), 1]);
  });

  test("is as wide as ever where the way turns around", () => {
    const { tidySide } = ribbon([{ points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 0 }], walked: [0, 10, 20] }]);
    for (let i = 0; i < 6; i++) expect(Math.hypot(...sidesOf(tidySide, i))).toBeLessThan(2.1);
  });

  test("never twists, also where the way turns around, on the floor or only in the photo", () => {
    const [forth, back] = [[{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: -50, y: 0 }], [{ x: 0, y: 0 }, { x: -1, y: 0 }, { x: -50, y: 0 }]];
    for (const [points, seen] of [[forth, forth], [back, forth], [forth, back]]) {
      const { tidySide, seenSide, tidy, index, walked } = ribbon([{ points, seen, walked: [0, 1, 52] }]);
      expect(index).toHaveLength(12);
      for (const side of [tidySide, seenSide]) {
        for (let i = 0; i < index.length; i += 6) {
          const [[x, y], [u, v]] = [sidesOf(side, index[i]), sidesOf(side, index[i + 2])];
          expect(Math.hypot(x, y)).toBeCloseTo(1);
          expect(x * u + y * v).toBeCloseTo(1); // Both ends of a piece have the same side on the right.
        }
      }
      expect([sidesOf(tidy, index[6]), walked[index[6]]]).toEqual([[points[1].x, 0], 1]);
    }
  });

  test("puts several strips into one, without joining them", () => {
    const strip = { points: [{ x: 0, y: 0 }, { x: 1, y: 0 }], walked: [0, 1] };
    const { index, edge, strip: numbers } = ribbon([strip, strip]);
    expect(edge).toHaveLength(8);
    expect([...numbers]).toEqual([0, 0, 0, 0, 1, 1, 1, 1]);
    expect([...index].slice(6).every((i) => i >= 4)).toBe(true);
  });
});
