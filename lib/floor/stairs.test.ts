import { describe, expect, test } from "vitest";
import { planOf } from "../motion/ways";
import { distance, isInside } from "./geometry";
import { stepsOf } from "./stairs";
import { INPUTS, SAMPLE_INPUTS } from "./testing";
import type { Floor, FloorExit, Wall } from "./types";

const [hotel, apartments, office] = SAMPLE_INPUTS.map((input) => planOf(input).floor);
const wayOut = ({ exits }: Floor, id: string) => exits.find((exit) => exit.id === id)!;
const middle = ({ a, b }: Wall) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** Do two walls cross? Touching counts. */
function cross({ a, b }: Wall, { a: c, b: d }: Wall): boolean {
  const side = (p: { x: number; y: number }, q: typeof p, r: typeof p) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
}

describe("the steps where the way ends", () => {
  test("lie across the way, behind the tip of its arrow, all equally far apart", () => {
    const exit = wayOut(hotel, "E2");
    const steps = stepsOf(exit, hotel);
    expect(steps).toHaveLength(6);
    const places = steps.map(middle);
    const gaps = places.slice(1).map((place, i) => distance(place, places[i]));
    for (const gap of gaps) expect(gap).toBeCloseTo(gaps[0], 6);
    expect(distance(places[0], exit.place)).toBeLessThan(1);
    // The way goes to the left there, so the steps stand upright next to each other.
    for (const { a, b } of steps) expect(Math.abs(a.x - b.x)).toBeLessThan(0.35 * Math.abs(a.y - b.y));
    expect(places[5].x).toBeLessThan(places[0].x);
    expect(places[0].x).toBeLessThan(exit.place.x);
  });

  test("are there for both exits of the hotel and of the apartments, and not in the office: it has none", () => {
    for (const [name, floor] of Object.entries({ hotel, apartments })) for (const exit of floor.exits.filter(({ isWayOut }) => isWayOut)) expect(stepsOf(exit, floor).length, `${name} ${exit.id}`).toBeGreaterThanOrEqual(4);
    for (const exit of office.exits) expect(stepsOf(exit, office)).toEqual([]);
  });

  test("need a map that says so. Maybe isn't enough, and an elevator has none", () => {
    const exit: FloorExit = wayOut(hotel, "E2");
    expect(stepsOf({ ...exit, needsStairs: null }, hotel)).toEqual([]);
    expect(stepsOf({ ...exit, needsStairs: false }, hotel)).toEqual([]);
    expect(stepsOf({ ...exit, isWayOut: false }, hotel)).toEqual([]);
  });

  test("and there have to be enough of them, or it isn't clear what they are", () => {
    const exit = wayOut(hotel, "E2");
    const { x, y } = exit.place;
    expect(stepsOf(exit, { ...hotel, walls: [...hotel.walls, { a: { x: x - 1.5, y: y - 5 }, b: { x: x - 1.5, y: y + 5 } }] })).toEqual([]);
  });

  test.each(INPUTS)("$name: they go through no wall and lie on the plate", (input) => {
    const { floor } = planOf(input);
    for (const exit of floor.exits) {
      const steps = stepsOf(exit, floor);
      if (steps.length === 0) continue;
      expect(steps.length).toBeGreaterThanOrEqual(4);
      for (const step of steps) {
        for (const wall of floor.walls) expect(cross(step, wall), `${exit.id} at ${JSON.stringify(wall)}`).toBe(false);
        for (const end of [step.a, step.b]) expect(isInside(floor.outline, end), exit.id).toBe(true);
        expect(distance(step.a, step.b)).toBeGreaterThan(floor.halfWidth);
      }
    }
  });
});
