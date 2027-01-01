import { describe, expect, test } from "vitest";
import { closestOn, lengthOf, partOf, wayThrough } from "./way";

const corner = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 5 }];

describe("a way with corners", () => {
  test("knows where it comes closest to a place, and how far along that is", () => {
    expect(closestOn(corner, { x: 4, y: 3 })).toEqual({ at: { x: 4, y: 0 }, along: 4, away: 3 });
    expect(closestOn(corner, { x: 12, y: 2 })).toEqual({ at: { x: 10, y: 2 }, along: 12, away: 2 });
    expect(closestOn(corner, { x: 10, y: 9 })).toEqual({ at: { x: 10, y: 5 }, along: 15, away: 4 });
  });
  test("takes the later place if it comes equally close twice", () => {
    const back = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 0 }];
    expect(closestOn(back, { x: 4, y: 0 }).along).toBeCloseTo(16);
  });
  test("can be walked in part, and backwards", () => {
    expect(lengthOf(corner)).toBe(15);
    expect(partOf(corner, 4, 12)).toEqual([{ x: 4, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 2 }]);
    expect(partOf(corner, 12, 4)).toEqual([{ x: 10, y: 2 }, { x: 10, y: 0 }, { x: 4, y: 0 }]);
    expect(partOf(corner, 2, 5)).toEqual([{ x: 2, y: 0 }, { x: 5, y: 0 }]);
  });
  test("leads around the corners behind a door to the stairs, from either end", () => {
    const [a, b] = [{ x: 0, y: 0 }, { x: 10, y: 5 }];
    const exits = [{ id: "E", corners: [{ x: 8, y: 0 }, { x: 8, y: 5 }] }, { id: "other", corners: [{ x: 1, y: 1 }] }];
    expect(wayThrough({ from: "J", to: "E", a, b }, exits)).toEqual([a, { x: 8, y: 0 }, { x: 8, y: 5 }, b]);
    expect(wayThrough({ from: "E", to: "J", a: b, b: a }, exits)).toEqual([b, { x: 8, y: 5 }, { x: 8, y: 0 }, a]);
    expect(wayThrough({ from: "J", to: "K", a, b }, exits)).toEqual([a, b]);
  });
});
