import { describe, expect, test } from "vitest";
import type { Bar } from "./geometry";
import { bar, hallway } from "./testing";
import { findLines, findWalls } from "./trace";

// 10 pixels are one floor unit.

const corridor = hallway(100, 300, 900, 300);
/** From one end to the other, in whole pixels. */
const ends = (bars: Bar[]) =>
  bars
    .map(({ x, y, length, angle }) => [-0.5, 0.5].flatMap((half) => [x + half * length * Math.cos(angle), y + half * length * Math.sin(angle)]).map((value) => Math.round(value) + 0))
    .sort((p, q) => p[0] - q[0] || p[1] - q[1]);

describe("findLines", () => {
  test("joins pieces of a wall, but not across a door", () => {
    expect(ends(findLines([bar(100, 100, 200, 100), bar(203, 100, 300, 100)], []))).toEqual([[100, 100, 300, 100]]);
    expect(findLines([bar(100, 100, 200, 100), bar(218, 100, 300, 100)], [])).toHaveLength(2);
  });

  test("draws one wall for the two lines of its sides", () => {
    const [wall, ...others] = findLines([bar(100, 100, 400, 100, 2), bar(100, 108, 400, 108, 2)], []);
    expect(others).toEqual([]);
    expect(wall.y).toBeCloseTo(104);
    expect(wall.thickness).toBeCloseTo(10);
  });

  test("keeps the walls on both sides of a narrow hallway apart", () => {
    const walls = [bar(100, 295, 900, 295, 2), bar(100, 305, 900, 305, 2)];
    expect(findLines(walls, [corridor])).toHaveLength(2);
  });

  test("drops stairs, icons and lines in another color", () => {
    const wall = bar(100, 100, 500, 100);
    const stairs = [0, 8, 16, 24, 32].map((x) => bar(600 + x, 120, 600 + x, 180, 2));
    const icon = bar(700, 150, 720, 150, 15);
    const route: Bar = { ...bar(100, 200, 500, 200), ink: [0.1, 1, 1] };
    expect(findLines([wall, ...stairs, icon, route], [])).toEqual([wall]);
  });

  test("doesn't join the box around a symbol with a wall", () => {
    const side: Bar = { ...bar(203, 100, 233, 100), isBox: true };
    expect(findLines([bar(100, 100, 200, 100), side], [])).toEqual([bar(100, 100, 200, 100), side]);
  });
});

describe("findWalls", () => {
  // Four rooms above the hallway.
  const top = bar(100, 100, 900, 100);
  const walls = [top, bar(100, 280, 900, 280), bar(100, 320, 900, 320), ...[100, 300, 500, 700, 900].map((x) => bar(x, 100, x, 280))];

  test("keeps the walls of a building", () => {
    expect(ends(findWalls(walls, [corridor], 20))).toEqual(ends(walls));
  });

  test("clears the hallways, a narrow one less", () => {
    const across = bar(600, 280, 600, 320);
    const pieces = ends(findWalls([...walls, across], [corridor], 20)).filter(([x]) => x === 600);
    expect(pieces).toEqual([[600, 280, 600, 291], [600, 309, 600, 320]]);
    const narrow = [bar(100, 294, 900, 294), bar(100, 306, 900, 306)];
    expect(findWalls(narrow, [corridor], 6)).toHaveLength(2);
  });

  // Seen on the hotel and the apartments: the way to the stairs turns before their door, and runs right over its wall.
  test("keeps the walls where a way to the stairs cuts a corner", () => {
    const stairs = { ...hallway(880, 300, 940, 200), leadsOut: [false, true] as [boolean, boolean] };
    expect(ends(findWalls(walls, [corridor, stairs], 20))).toEqual(ends(walls));
    // Any other hallway can lead at a slant too, and then nothing stands in it.
    const slanted = { ...stairs, leadsOut: [false, false] as [boolean, boolean] };
    expect(ends(findWalls(walls, [corridor, slanted], 20))).not.toEqual(ends(walls));
  });

  test("drops what doesn't hold together with a wall at a hallway", () => {
    const legend = [bar(100, 500, 400, 500), bar(100, 600, 400, 600), bar(100, 500, 100, 600), bar(400, 500, 400, 600)];
    expect(ends(findWalls([...walls, ...legend], [corridor], 20))).toEqual(ends(walls));
  });

  test("drops the box around a symbol, but not the walls that only touch the box", () => {
    const box = [bar(500, 320, 530, 320), bar(500, 350, 530, 350), bar(500, 320, 500, 350), bar(530, 320, 530, 350)].map((side) => ({ ...side, isBox: true }));
    const counter = bar(515, 356, 575, 356);
    expect(ends(findWalls([...walls, ...box, counter], [corridor], 20))).toEqual(ends([...walls, counter]));
    expect(ends(findWalls([...walls, counter], [corridor], 20))).toEqual(ends(walls));
  });

  test("drops the line around the page, even where the building touches it", () => {
    // The building's top wall is a part of it.
    const withFrame = walls.map((wall) => (wall === top ? bar(100, 100, 1500, 100) : wall));
    expect(ends(findWalls(withFrame, [corridor], 20))).toEqual(ends(walls));
  });
});
