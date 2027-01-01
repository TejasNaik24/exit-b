import { describe, expect, test } from "vitest";
import { isInside } from "../floor/geometry";
import { findOutline } from "./outline";
import { bar, hallway } from "./testing";

// 10 pixels are one floor unit. The building is 800 x 400 with a hallway through its middle.

const SIZE = { width: 1080, height: 700 };

const middle = hallway(100, 300, 900, 300);
const sides = [bar(100, 280, 900, 280), bar(100, 320, 900, 320)];
const building = [bar(100, 100, 900, 100), bar(100, 500, 900, 500), bar(100, 100, 100, 280), bar(900, 100, 900, 280), bar(100, 320, 100, 500), bar(900, 320, 900, 500), ...sides];

describe("findOutline", () => {
  test("goes around the outer walls in a few straight lines", () => {
    const outline = findOutline(building, [middle], 20, SIZE)!;
    expect(outline.length).toBeLessThan(14);
    const [xs, ys] = [outline.map(({ x }) => x), outline.map(({ y }) => y)];
    for (const [found, real] of [[Math.min(...ys), 100], [Math.max(...ys), 500]]) expect(Math.abs(found - real)).toBeLessThan(8);
    // The hallway may reach out a bit where it leads through an exit.
    for (const [found, real] of [[Math.min(...xs), 100], [Math.max(...xs), 900]]) expect(Math.abs(found - real)).toBeLessThan(20);
  });

  test("closes a gap in the outer wall", () => {
    const withGap = [bar(100, 100, 450, 100), bar(530, 100, 900, 100), ...building.slice(1)];
    expect(isInside(findOutline(withGap, [middle], 20, SIZE)!, { x: 490, y: 150 })).toBe(true);
  });

  test("follows a building with a corner missing", () => {
    const shape = [bar(100, 100, 500, 100), bar(500, 100, 500, 280), bar(100, 500, 900, 500), bar(100, 100, 100, 280), bar(100, 320, 100, 500), bar(900, 320, 900, 500), ...sides];
    const outline = findOutline(shape, [middle], 20, SIZE)!;
    expect(isInside(outline, { x: 300, y: 200 })).toBe(true);
    expect(isInside(outline, { x: 800, y: 180 })).toBe(false);
  });

  test("gives up rather than leave out a hallway", () => {
    const elsewhere = hallway(100, 670, 300, 670);
    expect(findOutline(building, [middle, elsewhere], 5, SIZE)).toBeNull();
  });
});
