import { describe, expect, test } from "vitest";
import type { Wall } from "../floor/types";
import { traceLines } from "./lines";
import { drawPlan } from "./madeUpPlan";
import { readPhoto } from "./read";
import { nearest, onPhoto, pointsOn, sample, share } from "./testing";

// All in pixels of the photo.

const isOnOneOf = (walls: Wall[], p: { x: number; y: number }) => nearest(walls, p) < 6;

describe("traceLines", () => {
  test.each([{}, { isInverted: true }])("finds the walls of a building before anyone has read the sign %o", (options) => {
    const plan = drawPlan(options);
    const [lines, walls] = [traceLines(plan.pixels), onPhoto(plan.walls, plan.straight)];
    expect(share(pointsOn(walls, 4), (p) => isOnOneOf(lines, p))).toBeGreaterThan(0.95);
    // Without the frames and the text.
    expect(share(pointsOn(lines, 4), (p) => isOnOneOf(walls, p))).toBeGreaterThan(0.95);
  });

  test("gives the long ones first", () => {
    const lengths = traceLines(drawPlan().pixels).map(({ a, b }) => Math.hypot(b.x - a.x, b.y - a.y));
    expect(lengths).toEqual([...lengths].sort((p, q) => q - p));
  });

  test("finds nothing on an empty wall", () => {
    expect(traceLines({ width: 60, height: 40, data: new Uint8ClampedArray(60 * 40 * 4).fill(200) })).toEqual([]);
  });

  test.each(["hotel", "apartments", "office"] as const)("%s: most of it is on the printed walls", async (id) => {
    const { pixels, photo, sign } = await sample(id);
    const { walls, straight } = readPhoto(pixels, photo, sign);
    const printed = onPhoto(walls!, straight);
    expect(share(pointsOn(traceLines(pixels), 4), (p) => isOnOneOf(printed, p))).toBeGreaterThan(0.6);
  });
});
