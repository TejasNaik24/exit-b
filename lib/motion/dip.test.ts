import { describe, expect, it } from "vitest";
import { SAMPLE_INPUTS } from "../floor/testing";
import { dipAt } from "./dip";
import { atRest, settleAt, settleMs } from "./flip";
import { planOf } from "./ways";

const { normal, blocked } = planOf(SAMPLE_INPUTS[0]).ways;

describe("how far the room light is down", () => {
  it("is on while the way is free, and when the other way is there", () => {
    expect(dipAt(atRest(normal))).toBe(0);
    expect(dipAt(atRest(blocked))).toBe(0);
  });
  it("goes down when something blocks the hallway, and comes back with the new line, without a jump", () => {
    const all = settleMs(atRest(normal), blocked);
    const dips = Array.from({ length: Math.ceil(all / 10) + 1 }, (_, i) => dipAt(settleAt(atRest(normal), blocked, i * 10)));
    const lowest = dips.indexOf(Math.max(...dips));
    expect(dips[lowest]).toBeGreaterThan(0.9);
    dips.forEach((dip, i) => {
      if (i === 0) return expect(dip).toBe(0);
      expect(Math.abs(dip - dips[i - 1])).toBeLessThan(0.12);
      expect(i <= lowest ? dip >= dips[i - 1] : dip <= dips[i - 1]).toBe(true);
    });
  });
  it("stays down when there's no other way out", () => {
    expect(dipAt(atRest({ ...blocked, way: null, exit: null }))).toBe(1);
  });
});
