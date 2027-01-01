import { describe, expect, test } from "vitest";
import { fitLook, GREY } from "./look";

describe("fitLook", () => {
  test("keeps everything as it is for a normal hallway", () => {
    expect(fitLook(GREY, 1.9)).toEqual(GREY);
  });

  test("makes walls and lines smaller in a narrow hallway, so the walls don't hide the line", () => {
    for (const halfWidth of [0.66, 0.73, 1.1, 1.3, 1.5]) {
      const { wallHeight, wallWidth, lineWidth } = fitLook(GREY, halfWidth);
      expect(wallHeight).toBeLessThan(GREY.wallHeight);
      expect(wallWidth).toBeLessThan(GREY.wallWidth);
      expect(lineWidth + wallWidth).toBeLessThan(2 * halfWidth);
      // Seen from the usual angle, at least half of the line is in front of nothing.
      expect(halfWidth - wallWidth / 2 - wallHeight * Math.tan(0.58)).toBeGreaterThan(-0.05 * halfWidth);
    }
  });

  test("doesn't make them bigger than the design says", () => {
    expect(fitLook(GREY, 4)).toEqual(GREY);
  });

  test("never lets them disappear", () => {
    const { wallHeight, wallWidth, lineWidth } = fitLook(GREY, 0.1);
    expect(wallHeight).toBeGreaterThanOrEqual(0.7);
    expect(wallWidth).toBeGreaterThanOrEqual(0.2);
    expect(lineWidth).toBeGreaterThanOrEqual(0.5);
  });
});
