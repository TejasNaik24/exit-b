import { describe, expect, test } from "vitest";
import { bar, hallway } from "./testing";
import { looksWhole, missingEdge, openEnds } from "./whole";

// 10 pixels are one floor unit. Four rooms of 200 x 180 above a hallway and four below it.

const corridor = hallway(100, 300, 900, 300);
const outline = [{ x: 98, y: 98 }, { x: 902, y: 98 }, { x: 902, y: 502 }, { x: 98, y: 502 }];

const rooms = [100, 300, 500, 700];
const top = bar(100, 100, 900, 100);
const bottom = bar(100, 500, 900, 500);
const between = [...rooms, 900].flatMap((x) => [bar(x, 100, x, 280), bar(x, 320, x, 500)]);
/** Walls along the hallway, with a door of 3 units into each room. */
const alongHallway = rooms.flatMap((x) => [280, 320].flatMap((y) => [bar(x, y, x + 85, y), bar(x + 115, y, x + 200, y)]));
const walls = [top, bottom, ...between, ...alongHallway];

describe("looksWhole", () => {
  test("accepts a building with all its walls", () => {
    expect(missingEdge(walls, outline, [corridor], 20)).toBe(0);
    expect(openEnds(walls, [corridor], 20)).toBe(0);
    expect(looksWhole(walls, outline, [corridor], 20)).toBe(true);
  });

  test("sees that an outer wall is missing", () => {
    const comb = walls.filter((wall) => wall !== top);
    expect(missingEdge(comb, outline, [corridor], 20)).toBeGreaterThan(700);
    expect(openEnds(comb, [corridor], 20)).toBeGreaterThan(0.08); // The five walls that led up to it.
    expect(looksWhole(comb, outline, [corridor], 20)).toBe(false);
  });

  test("doesn't mind one door in the outer wall, but a missing piece", () => {
    const withDoor = [bar(100, 100, 400, 100), bar(425, 100, 900, 100), ...walls.slice(1)];
    expect(looksWhole(withDoor, outline, [corridor], 20)).toBe(true);
    const withGap = [bar(100, 100, 400, 100), bar(480, 100, 900, 100), ...walls.slice(1)];
    expect(looksWhole(withGap, outline, [corridor], 20)).toBe(false);
  });

  test("doesn't count the ends of hallways as missing", () => {
    const wider = hallway(80, 300, 920, 300);
    expect(missingEdge(walls, outline, [wider], 20)).toBe(0);
  });

  test("doesn't mind walls that stop at a hallway, where a door is right at the corner", () => {
    // Only the rooms above it, and nothing across from their walls.
    const above = [top, ...[...rooms, 900].map((x) => bar(x, 100, x, 280))];
    expect(openEnds(above, [corridor], 20)).toBe(0);
    expect(openEnds(above, [hallway(100, 60, 900, 60)], 20)).toBeGreaterThan(0.4);
  });

  test("sees walls that stop inside of rooms, but not fittings", () => {
    const stub = (length: number) => rooms.map((x) => bar(x + 60, 200, x + 60 + length, 200));
    expect(openEnds([...walls, ...stub(70)], [corridor], 20)).toBeGreaterThan(0.1);
    expect(openEnds([...walls, ...stub(30)], [corridor], 20)).toBe(0);
  });
});
