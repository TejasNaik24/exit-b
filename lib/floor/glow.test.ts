import { describe, expect, test } from "vitest";
import { planOf } from "../motion/ways";
import { glowFrom } from "./glow";
import { INPUTS, SAMPLE_INPUTS } from "./testing";
import type { Floor, XY } from "./types";

const at = (x: number, y: number): XY => ({ x, y });
const exit = (id: string, place: XY, more: Partial<Floor["exits"][number]> = {}) => ({ id, at: place, place, corners: [], ...more }) as unknown as Floor["exits"][number];
const isFalling = (values: number[]) => values.every((value, i) => i === 0 || value < values[i - 1]);

describe("the light of an exit", () => {
  const floor = {
    hallways: [
      { from: "A", to: "C", a: at(0, 0), b: at(40, 0) },
      { from: "C", to: "B", a: at(40, 0), b: at(40, 30) },
      { from: "C", to: "D", a: at(40, 0), b: at(80, 0) },
      { from: "X", to: "Y", a: at(0, 50), b: at(20, 50) },
    ],
    exits: [exit("B", at(40, 30))],
  };
  const glow = glowFrom(floor, "B");

  test("is brightest at its door, and gets weaker on the way", () => {
    expect(glow(at(40, 30))).toBe(1);
    expect(isFalling([at(40, 30), at(40, 20), at(40, 10), at(40, 0), at(30, 0), at(10, 0), at(0, 0)].map(glow))).toBe(true);
  });

  test("gets around a corner, but loses a lot there, without a hard edge", () => {
    const [before, after] = [glow(at(40, 0)), glow(at(36, 0))];
    expect(after / before).toBeGreaterThan(0.6);
    expect(after / before).toBeLessThan(0.75);
    expect(glow(at(39.5, 0)) / before).toBeGreaterThan(0.93);
    expect(glow(at(44, 0))).toBeCloseTo(after); // The same to the other side.
  });

  test("keeps more of itself where the hallway goes straight on", () => {
    const straight = glowFrom({ ...floor, exits: [exit("A", at(0, 0))] }, "A");
    expect(straight(at(50, 0)) / straight(at(38, 0))).toBeGreaterThan(0.8);
    expect(straight(at(40, 10)) / straight(at(38, 0))).toBeLessThan(0.7);
  });

  test("doesn't get where no hallway leads", () => expect(glow(at(10, 50))).toBe(0));

  test("counts from the door, when the way goes on to the stairs behind it", () => {
    const behind = glowFrom({ ...floor, exits: [exit("B", at(48, 30), { at: at(42, 30), corners: [at(40, 30)] })], hallways: [floor.hallways[0], { ...floor.hallways[1], b: at(48, 30) }] }, "B");
    expect(behind(at(48, 30))).toBe(1);
    expect(behind(at(42, 30))).toBe(1);
    expect(behind(at(40, 15))).toBeLessThan(1);
  });
});

test("in the hotel, Exit B's light leads to Exit B, and it's darkest at Exit A", () => {
  const { floor, ways: { a, b, blocked } } = planOf(SAMPLE_INPUTS.find(({ name }) => name === "sample/hotel")!);
  const glow = glowFrom(floor, b!.destination.id);
  const doorOf = (id: string) => floor.exits.find((exit) => exit.id === id)!.at;
  const points = blocked.way!.points;
  const onWay = [0, 0.3, 0.6, 1].map((share) => glow(points[Math.round(share * (points.length - 1))]));
  expect(isFalling([...onWay].reverse())).toBe(true);
  expect(onWay[0]).toBeGreaterThan(0.25); // You're still in the light.
  expect(glow(doorOf(a!.destination.id))).toBeLessThan(0.65 * onWay[0]);
});

test.each(INPUTS)("$name: always something from 0 to 1, and all of it at the exit", (input) => {
  const { floor } = planOf(input);
  for (const { id, at, place } of floor.exits) {
    const glow = glowFrom(floor, id);
    expect(glow(place)).toBeCloseTo(1);
    expect(glow(at)).toBeGreaterThan(0.9);
    for (const { a, b } of floor.hallways) for (const p of [a, b]) {
      expect(glow(p)).toBeGreaterThanOrEqual(0);
      expect(glow(p)).toBeLessThanOrEqual(1);
    }
  }
});
