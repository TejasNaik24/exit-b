import { describe, expect, test } from "vitest";
import { measureFit } from "./fit";
import { bar, hallway } from "./testing";

// A hallway of 100 floor units from left to right, in pixels of the straightened map: 10 for each unit.

const corridor = hallway(0, 100, 1000, 100);
const bothSides = (half: number, from = 0, to = 1000) => [bar(from, 100 - half, to, 100 - half), bar(from, 100 + half, to, 100 + half)];

describe("measureFit", () => {
  test("a hallway with a wall along both sides", () => {
    const { score, halfWidth } = measureFit(bothSides(20), [corridor]);
    expect(score).toBe(1);
    expect(halfWidth).toBeCloseTo(18); // To where the walls start.
  });

  test("counts the sides that have a wall", () => {
    expect(measureFit(bothSides(20, 0, 500), [corridor]).score).toBeCloseTo(0.5, 1);
    expect(measureFit([bar(0, 80, 1000, 80)], [corridor]).score).toBeCloseTo(0.5, 1);
  });

  test("a wall across the hallway costs something, but not where it leads out", () => {
    const across = (x: number) => bar(x, 80, x, 120);
    expect(measureFit([...bothSides(20), across(400)], [corridor]).score).toBeCloseTo(0.92, 1);
    expect(measureFit([...bothSides(20), across(400), across(600)], [corridor]).score).toBeCloseTo(0.84, 1);
    expect(measureFit([...bothSides(20), across(5)], [corridor]).score).toBeCloseTo(1, 1);
  });

  test("doesn't take the printed route or the box around a symbol for a wall", () => {
    const box = { ...bar(300, 90, 330, 90), isBox: true };
    for (const line of [bar(100, 101, 900, 101), box]) {
      expect(measureFit([...bothSides(20), line], [corridor])).toEqual(measureFit(bothSides(20), [corridor]));
    }
  });

  test("gives no width when the places don't agree", () => {
    const steps = [10, 20, 40, 80].flatMap((half, i) => bothSides(half, i * 250, (i + 1) * 250));
    expect(measureFit(steps, [corridor]).halfWidth).toBeNull();
  });

  test("gives no width when only a few places have two walls, or one is much further away", () => {
    expect(measureFit(bothSides(20, 0, 40), [corridor]).halfWidth).toBeNull();
    expect(measureFit([bar(0, 85, 1000, 85), bar(0, 160, 1000, 160)], [corridor]).halfWidth).toBeNull();
  });

  test("fits nothing without walls or without hallways", () => {
    expect(measureFit([], [corridor])).toEqual({ score: 0, halfWidth: null });
    expect(measureFit(bothSides(20), []).halfWidth).toBeNull();
  });
});
