import { describe, expect, test } from "vitest";
import { randomly } from "./madeUpPlan";
import { brightest, darkest, percentile, soften, warp, type Pixels } from "./pixels";

const SIZE = { width: 31, height: 17 };
const random = randomly(1);
const LAYER = { ...SIZE, values: Float32Array.from({ length: 31 * 17 }, () => Math.round(random() * 100)) };

/** Every value within `radius` of a pixel, a square around it. */
function around(x: number, y: number, radius: number): number[] {
  const found: number[] = [];
  for (let row = Math.max(0, y - radius); row <= Math.min(SIZE.height - 1, y + radius); row++) {
    for (let column = Math.max(0, x - radius); column <= Math.min(SIZE.width - 1, x + radius); column++) {
      found.push(LAYER.values[row * SIZE.width + column]);
    }
  }
  return found;
}

describe("pixels", () => {
  test.each([1, 4, 40])("the brightest and darkest within %i pixels are the same as looking one by one", (radius) => {
    const [bright, dark] = [brightest(LAYER, radius), darkest(LAYER, radius)];
    for (let y = 0; y < SIZE.height; y++) {
      for (let x = 0; x < SIZE.width; x++) {
        expect(bright.values[y * SIZE.width + x]).toBe(Math.max(...around(x, y, radius)));
        expect(dark.values[y * SIZE.width + x]).toBe(Math.min(...around(x, y, radius)));
      }
    }
  });

  test("softening keeps an even layer even and spreads a dot", () => {
    const even = soften({ width: 4, height: 3, values: new Float32Array(12).fill(0.5) });
    expect([...even.values]).toEqual(Array.from({ length: 12 }, () => 0.5));
    const dot = new Float32Array(25);
    dot[12] = 16;
    expect([...soften({ width: 5, height: 5, values: dot }).values].slice(6, 9)).toEqual([1, 2, 1]);
  });

  test("a percentile is the value with that share below it", () => {
    expect(percentile([5, 1, 4, 2, 3], 0)).toBe(1);
    expect(percentile([5, 1, 4, 2, 3], 0.5)).toBe(3);
    expect(percentile([5, 1, 4, 2, 3], 1)).toBe(5);
    expect(percentile([], 0.5)).toBeNaN();
  });

  test("moving a picture keeps the middle of each pixel in place", () => {
    const pixels: Pixels = { width: 3, height: 2, data: new Uint8ClampedArray(24) };
    for (let i = 0; i < 6; i++) pixels.data.set([i * 40, 10, 20, 255], i * 4);
    const red = ({ data }: Pixels) => Array.from({ length: data.length / 4 }, (_, i) => data[i * 4]);
    expect(warp(pixels, 3, 2, [1, 0, 0, 0, 1, 0, 0, 0, 1])).toEqual(pixels);
    // Twice as large: pixel 2 of 6 sits at 1.25 in the small one, a quarter of the way from pixel 0 to pixel 1.
    expect(red(warp(pixels, 6, 2, [0.5, 0, 0, 0, 1, 0, 0, 0, 1])).slice(0, 6)).toEqual([0, 10, 30, 50, 70, 80]);
    // Places outside show the edge.
    expect(red(warp(pixels, 2, 1, [1, 0, -5, 0, 1, 0, 0, 0, 1]))).toEqual([0, 0]);
  });
});
