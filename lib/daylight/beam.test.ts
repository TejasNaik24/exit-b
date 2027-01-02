import { describe, expect, test } from "vitest";
import type { Rect, XY } from "../floor/types";
import { awayFrom, type Beam, beamFrom, cornersOf, doorOf, FIRST_WAY, nearest, ONE_WAY, pixelOf, stripAt } from "./beam";

const DEGREE = Math.PI / 180;
/** Whether a place is between the two edges of the light. */
function isLit({ left, leftAngle, right, rightAngle }: Beam, { x, y }: XY) {
  const side = (post: XY, angle: number) => Math.cos(angle) * (y - post.y) - Math.sin(angle) * (x - post.x);
  return side(left, leftAngle) > 0 && side(right, rightAngle) < 0;
}
const DOOR: Rect = { x: 560, y: 180, width: 44, height: 78 };
const WORDS: Rect = { x: 72, y: 90, width: 400, height: 120 };
const BUTTON: Rect = { x: 72, y: 774, width: 282, height: 56 };

describe("a pixel of the drawing", () => {
  test("is a real one at 1440 x 900", () => expect(pixelOf({ width: 1440, height: 900 })).toBe(1));
  test("follows the shorter side", () => {
    expect(pixelOf({ width: 2560, height: 1440 })).toBeCloseTo(1.6);
    expect(pixelOf({ width: 1280, height: 1400 })).toBeCloseTo(1280 / 1440);
  });
  test("leaves room for small words in a low window", () => expect(pixelOf({ width: 1440, height: 700 })).toBeLessThan(700 / 900));
});

describe("the light out of a door", () => {
  test.each([
    ["to the left", DOOR, [WORDS, BUTTON]],
    ["to the left and up", { ...DOOR, x: 1100, y: 550 }, [WORDS, BUTTON]],
    ["to the right", { ...DOOR, x: 72 }, [{ x: 500, y: 200, width: 600, height: 400 }]],
  ])("holds every corner of what it's for, %s", (_, door, places) => {
    const beam = beamFrom(doorOf(door, places), places, 1);
    for (const corner of places.flatMap(cornersOf)) expect(isLit(beam, corner), JSON.stringify(corner)).toBe(true);
  });
  test("starts at two corners of the doorway you see", () => {
    const { left, right } = beamFrom(doorOf(DOOR, [WORDS]), [WORDS], 1);
    const corners = cornersOf(DOOR);
    expect(corners).toContainEqual(left);
    expect(corners).toContainEqual(right);
    expect(left).not.toEqual(right);
  });
  test("never falls behind its door", () => expect(isLit(beamFrom(doorOf(DOOR, [WORDS]), [WORDS], 1), { x: 1000, y: 200 })).toBe(false));
  test("is still strong at the words when the door is far away", () => {
    const door = { ...DOOR, x: 2000 };
    expect(beamFrom(doorOf(door, [WORDS]), [WORDS], 1).half).toBeGreaterThan(1700);
  });
  test("sends shadows away from it", () => expect(Math.cos(awayFrom(doorOf(DOOR, [WORDS]), BUTTON))).toBeLessThan(0));
});

test("an angle turns the short way", () => {
  expect(nearest(-170 * DEGREE, 170 * DEGREE)).toBeCloseTo(190 * DEGREE);
  expect(nearest(350 * DEGREE, 0)).toBeCloseTo(-10 * DEGREE);
});

describe("the strip of light while Gemini thinks", () => {
  const photo: Rect = { x: 328, y: 104, width: 1040, height: 585 };
  const ajar: Rect = { x: 72, y: 164, width: 104, height: 224 };
  const at = (ms: number) => stripAt(photo, ajar, ms);
  test("comes out of the door", () => expect(at(0).post).toEqual({ x: 176, y: 276 }));
  test("goes one way, and then back the same way", () => {
    const [start, top] = [at(0).angle, at(FIRST_WAY).angle];
    expect(top).toBeLessThan(start);
    expect(at(FIRST_WAY + ONE_WAY / 2).angle).toBeCloseTo((start + top) / 2);
    expect(at(FIRST_WAY + ONE_WAY).angle).toBeCloseTo(start);
    expect(at(FIRST_WAY + 2 * ONE_WAY).angle).toBeCloseTo(top);
    expect([at(0).isBack, at(FIRST_WAY - 1).isBack, at(FIRST_WAY + 1).isBack]).toEqual([false, false, true]);
  });
  // The real reading of the hotel thought for 5.6 seconds. Each printed line shows once the light gets there, so by then it has to be past most of them.
  test("is fast enough for a real reading", () => {
    const [start, top] = [at(0).angle, at(FIRST_WAY).angle];
    expect((at(5600).angle - start) / (top - start)).toBeGreaterThan(0.9);
    // The lowest walls of the hotel, where they are on this photo.
    expect(at(1500).lead).toBeLessThan(Math.atan2(560 - 276, 1000 - 176));
  });
  test("never jumps", () => {
    for (let ms = 0; ms < FIRST_WAY + 2 * ONE_WAY; ms += 16) expect(Math.abs(at(ms + 16).angle - at(ms).angle)).toBeLessThan(0.2 * DEGREE);
  });
  test("always lies on the photo", () => {
    for (let ms = 0; ms <= 4 * ONE_WAY; ms += 1000) {
      const { angle, post } = at(ms);
      const y = post.y + Math.tan(angle) * (photo.x + photo.width / 2 - post.x);
      expect(y, `${ms}`).toBeGreaterThan(photo.y);
      expect(y, `${ms}`).toBeLessThan(photo.y + photo.height * 1.6);
    }
  });
});
