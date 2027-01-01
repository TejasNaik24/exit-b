import { describe, expect, test } from "vitest";
import { findBars } from "./bars";
import { degreesApart, DEGREES, endsOf, type Bar } from "./geometry";
import type { Pixels } from "./pixels";

const [WIDTH, HEIGHT] = [500, 400];

type Box = [left: number, top: number, right: number, bottom: number];
/** Light paper with dark and red boxes on it. */
function paperWith(dark: Box[], red: Box[] = []): Pixels {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(220);
  const fill = ([left, top, right, bottom]: Box, color: number[]) => {
    for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) data.set(color, (y * WIDTH + x) * 4);
  };
  for (const box of dark) fill(box, [30, 30, 30]);
  for (const box of red) fill(box, [210, 40, 40]);
  return { width: WIDTH, height: HEIGHT, data };
}
/** The four thin walls of a small square. */
const square = (left: number, top: number, size = 30): Box[] => [
  [left, top, left + size, top + 2],
  [left, top + size - 2, left + size, top + size],
  [left, top, left + 2, top + size],
  [left + size - 2, top, left + size, top + size],
];
const isLevel = (bar: Bar) => degreesApart(bar.angle, 0) < 45;
const lean = (bar: Bar) => degreesApart(bar.angle, isLevel(bar) ? 0 : 90 * DEGREES);

describe("findBars", () => {
  test("finds a wall with its place, length and thickness", () => {
    const bars = findBars(paperWith([[100, 200, 300, 206]]), false, []);
    expect(bars).toHaveLength(1);
    const { a, b } = endsOf(bars[0]);
    for (const [found, real] of [[a.x, 100], [b.x, 300], [a.y, 203], [b.y, 203]]) expect(Math.abs(found - real)).toBeLessThan(2);
    expect(bars[0].thickness).toBeGreaterThan(4.5);
    expect(bars[0].thickness).toBeLessThan(8.5);
  });

  test("keeps a door open", () => {
    const bars = findBars(paperWith([[100, 200, 200, 206], [220, 200, 320, 206]]), false, []);
    expect(bars.map(({ x }) => Math.round(x / 10) * 10).sort()).toEqual([150, 270]);
  });

  test("finds a short wall between two doors, where a wall between two rooms ends", () => {
    // Like the hotel's hallway between rooms 324 and 326.
    const spans = (boxes: Box[]) =>
      findBars(paperWith(boxes), false, [])
        .filter((bar) => isLevel(bar) && Math.abs(bar.y - 203) < 2)
        .map((bar) => [endsOf(bar).a.x, endsOf(bar).b.x].sort((p, q) => p - q))
        .sort((p, q) => p[0] - q[0]);
    const [before, short, after, rooms]: Box[] = [[100, 200, 200, 206], [221, 200, 239, 206], [260, 200, 360, 206], [227, 100, 233, 203]];
    const found = spans([before, short, after, rooms]);
    expect(found).toHaveLength(3);
    for (const [i, [from, to]] of [[100, 200], [221, 239], [260, 360]].entries()) {
      expect(Math.abs(found[i][0] - from)).toBeLessThan(2.5);
      expect(Math.abs(found[i][1] - to)).toBeLessThan(2.5);
    }
    // On its own it can be a letter or a symbol.
    expect(spans([before, short, after])).toHaveLength(2);
    expect(spans([before, short, rooms])).toHaveLength(1);
    expect(spans([before, [221, 210, 239, 216], after, rooms])).toHaveLength(2);
  });

  test("keeps walls straight that start at the same wall, one a bit lower than the other", () => {
    // Like the hotel's hallway: a wall comes from the left, another one goes on to the right, 10 pixels lower.
    const bars = findBars(paperWith([[200, 50, 210, 350], [140, 200, 205, 206], [205, 210, 255, 217]]), false, []);
    expect(bars).toHaveLength(3);
    for (const bar of bars) expect(lean(bar)).toBeLessThan(1);
  });

  test("keeps a long wall straight where thick things touch its ends", () => {
    const bars = findBars(paperWith([[200, 20, 207, 340], [190, 30, 201, 70], [208, 330, 214, 390]]), false, []);
    const long = bars.reduce((best, bar) => (bar.length > best.length ? bar : best));
    expect(lean(long)).toBeLessThan(0.4);
    expect(Math.abs(long.x - 203.5)).toBeLessThan(1.5);
  });

  test("keeps the steps of stairs apart", () => {
    const steps = Array.from({ length: 8 }, (_, i): Box => [100, 100 + 5 * i, 180, 102 + 5 * i]);
    const bars = findBars(paperWith([...steps, [138, 96, 144, 142]]), false, []);
    for (const bar of bars) expect(lean(bar)).toBeLessThan(1);
    expect(bars.filter(isLevel).every(({ thickness }) => thickness < 5)).toBe(true);
  });

  test("follows a wall that really leans", () => {
    const steps = Array.from({ length: 200 }, (_, i): Box => [150 + i, 200 + Math.round(i * 0.05), 151 + i, 205 + Math.round(i * 0.05)]);
    const bars = findBars(paperWith(steps), false, []);
    expect(bars).toHaveLength(1);
    expect(bars[0].length).toBeGreaterThan(190);
    expect(bars[0].angle / DEGREES).toBeCloseTo(2.9, 0);
  });

  test("leaves out red lines and wide dark areas", () => {
    expect(findBars(paperWith([], [[100, 200, 300, 206]]), false, [])).toEqual([]);
    const sides = findBars(paperWith([[100, 100, 300, 300]]), false, []);
    expect(sides.filter(({ x, y }) => x > 115 && x < 285 && y > 115 && y < 285)).toEqual([]);
  });

  describe("with symbols in color", () => {
    const near = (bars: Bar[], x: number, y: number) => bars.filter((bar) => Math.hypot(bar.x - x, bar.y - y) < 20);

    test("marks the box around a symbol, but no small room and no wall beside a symbol", () => {
      const [wall, short]: Box[] = [[100, 200, 300, 206], [350, 200, 380, 206]];
      const symbols: Box[] = [[129, 166, 141, 184], [359, 180, 371, 198]];
      const bars = findBars(paperWith([wall, short, ...square(120, 160), ...square(220, 160)], symbols), false, []);
      expect(bars).toHaveLength(10);
      expect(bars.filter(({ isBox }) => isBox)).toEqual(near(bars, 135, 175));
    });

    test("lets walls go on behind a symbol", () => {
      const [above, below, aside]: Box[] = [[133, 60, 137, 160], [133, 190, 137, 300], [150, 260, 260, 264]];
      const bars = findBars(paperWith([above, below, aside, ...square(120, 160)], [[129, 166, 141, 184]]), false, []);
      const walls = bars.filter(({ isBox }) => !isBox).map((bar) => [endsOf(bar).a, endsOf(bar).b].map(({ x, y }) => (isLevel(bar) ? x : y)).sort((p, q) => p - q));
      expect(walls).toHaveLength(3);
      for (const [i, [from, to]] of [[60, 190], [160, 300], [150, 260]].entries()) {
        const found = walls.find((ends) => Math.abs(ends[0] - from) < 4 && Math.abs(ends[1] - to) < 4);
        expect(found, `wall ${i}`).toBeDefined();
      }
    });
  });
});
