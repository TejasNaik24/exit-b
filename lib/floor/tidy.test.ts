import { describe, expect, test } from "vitest";
import { ALL } from "../sign/fixtures/readings";
import { distance } from "./geometry";
import { move, straighten } from "./straighten";
import { tidy } from "./tidy";
import type { XY } from "./types";

const places = (points: Record<string, [number, number]>) =>
  new Map(Object.entries(points).map(([id, [x, y]]): [string, XY] => [id, { x, y }]));
const xy = (map: Map<string, XY>, id: string) => [map.get(id)!.x, map.get(id)!.y];

describe("tidy", () => {
  test("a hallway that leans a little becomes level, and the next one upright", () => {
    const after = tidy(places({ A: [0, 10], B: [40, 12], C: [41, 30] }), [["A", "B"], ["B", "C"]]);
    expect(xy(after, "A")).toEqual([0, 11]);
    expect(xy(after, "B")).toEqual([40.5, 11]);
    expect(xy(after, "C")).toEqual([40.5, 30]);
  });

  test("a real diagonal stays a diagonal", () => {
    const before = places({ A: [0, 0], B: [40, 8] });
    expect(tidy(before, [["A", "B"]])).toEqual(before);
  });

  test("a short end to an exit straightens more easily than a hallway between two others", () => {
    const points = places({ A: [0, 0], B: [40, 0], C: [48, 1.8] });
    expect(xy(tidy(points, [["A", "B"], ["B", "C"]]), "C")[1]).toBeCloseTo(0.6);
    const goesOn = places({ A: [0, 0], B: [40, 0], C: [48, 1.8], D: [48, 30] });
    expect(xy(tidy(goesOn, [["A", "B"], ["B", "C"], ["C", "D"]]), "C")[1]).toBe(1.8);
  });

  test("a long row of hallways doesn't drag its ends far away", () => {
    // Each one leans 4 degrees, so together they climb 7 units.
    const bend = places({ A: [0, 0], B: [25, 1.75], C: [50, 3.5], D: [75, 5.25], E: [100, 7] });
    const after = tidy(bend, [["A", "B"], ["B", "C"], ["C", "D"], ["D", "E"]]);
    for (const [id, p] of bend) expect(distance(p, after.get(id)!)).toBeLessThanOrEqual(2);
  });

  test("leaves the places it was given alone, even two at the same spot", () => {
    const before = places({ A: [5, 5], B: [5, 5] });
    const after = tidy(before, [["A", "B"]]);
    expect(after).toEqual(before);
    expect(after).not.toBe(before);
  });

  const readings = ALL.map(({ name, sign, size }) => {
    const { toFloor } = straighten(sign.mapCorners, size);
    const before = new Map(
      sign.nodes.map(({ id, point: [y, x] }) => [id, move(toFloor, { x: (x / 1000) * size.width, y: (y / 1000) * size.height })]),
    );
    const hallways = sign.edges.map(({ from, to }): [string, string] => [from, to]);
    return { name, before, hallways, after: tidy(before, hallways) };
  });

  test.each(readings)("$name: nothing moves more than 2 units", ({ before, after }) => {
    for (const [id, p] of before) expect(distance(p, after.get(id)!)).toBeLessThanOrEqual(2);
  });

  test.each([
    ["second/01", 0.9], // the three samples
    ["second/02", 0.85],
    ["second/12", 1],
    ["first/05", 1],
    ["first/13", 0.7], // has a wing that really is slanted
  ])("%s: at least %f of all hallway is exactly level or upright", (name, share) => {
    const { hallways, after } = readings.find((reading) => reading.name.startsWith(name))!;
    const lengths = hallways.map(([from, to]) => {
      const [a, b] = [after.get(from)!, after.get(to)!];
      return { length: distance(a, b), isStraight: a.x === b.x || a.y === b.y };
    });
    const sum = (all: typeof lengths) => all.reduce((total, { length }) => total + length, 0);
    expect(sum(lengths.filter(({ isStraight }) => isStraight)) / sum(lengths)).toBeGreaterThanOrEqual(share);
  });
});
