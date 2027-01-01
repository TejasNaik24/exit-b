import { describe, expect, test } from "vitest";
import { ARROW, fitLook, GREY, rgbOf } from "./look";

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

test("the arrows on the line stand out from a green that white words can lie on", () => {
  const light = (rgb: number[]) => {
    const [r, g, b] = rgb.map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
  };
  for (const green of ["#007a3d", "#00632f"]) {
    const line = rgbOf(green);
    expect(light(line.map((value) => value + (255 - value) * ARROW)) / light(line)).toBeGreaterThan(3);
  }
});

test("a map without printed rooms keeps more of its print, or its floor would be empty", () => {
  const look = { ...GREY, print: 0, printAlone: 0.5 };
  expect(fitLook(look, 2).print).toBe(0);
  expect(fitLook(look, 2, false).print).toBe(0.5);
  expect(fitLook({ ...GREY, print: 0.3 }, 2, false).print).toBe(0.3);
  // No walls keep the light of the door off the paper, and it would be all white.
  expect(fitLook({ ...look, doorLightReach: 240 }, 2, false).doorLightReach).toBe(40);
  expect(fitLook({ ...look, doorLightReach: 240 }, 2).doorLightReach).toBe(240);
});
