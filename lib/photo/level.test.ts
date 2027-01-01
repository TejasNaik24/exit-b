import { describe, expect, test } from "vitest";
import { move, straighten } from "../floor/straighten";
import type { Straight, XY } from "../floor/types";
import { level } from "./level";
import { drawPlan, PHOTO } from "./madeUpPlan";

/** How far the four sides of the drawn building lean in `straight`, in degrees. */
function leans(straight: Straight, truth: Straight): number[] {
  const corners = [{ x: 4, y: 4 }, { x: 84, y: 4 }, { x: 84, y: 44 }, { x: 4, y: 44 }];
  const [a, b, c, d] = corners.map((corner) => move(straight.toFloor, move(truth.toPhoto, corner)));
  const degrees = (p: XY, q: XY) => (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;
  return [degrees(a, b), degrees(d, c), degrees(a, d) - 90, degrees(b, c) - 90].map(Math.abs);
}

describe("level", () => {
  test.each([
    { x: 3, y: 2.5 },
    { x: -4, y: 1 },
    { x: 0, y: -4 },
  ])("turns the map until its walls are straight, with a corner off by %o", (slip) => {
    const { pixels, sign, straight } = drawPlan({ slip });
    const before = straighten(sign.mapCorners, PHOTO);
    const after = level(pixels, PHOTO, before, false);
    expect(Math.max(...leans(before, straight))).toBeGreaterThan(1.5);
    expect(Math.max(...leans(after, straight))).toBeLessThan(0.4);
    expect(after.tilted).toBe(true);
    // The building is 80 x 40, so a tenth of a degree doesn't matter but a wrong shape does.
    const [a, b, d] = [{ x: 4, y: 4 }, { x: 84, y: 4 }, { x: 4, y: 44 }].map((p) => move(after.toFloor, move(straight.toPhoto, p)));
    expect(Math.hypot(b.x - a.x, b.y - a.y) / Math.hypot(d.x - a.x, d.y - a.y)).toBeCloseTo(2, 1);
  });

  test("leaves a map alone that is already straight", () => {
    const { pixels, straight } = drawPlan();
    expect(level(pixels, PHOTO, straight, false)).toBe(straight);
  });

  test("leaves a map alone that has no lines to go by", () => {
    const { straight } = drawPlan();
    const blank = { ...PHOTO, data: new Uint8ClampedArray(PHOTO.width * PHOTO.height * 4).fill(200) };
    expect(level(blank, PHOTO, straight, false)).toBe(straight);
  });
});
