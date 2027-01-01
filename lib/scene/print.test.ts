import { describe, expect, test } from "vitest";
import { straighten } from "../floor/straighten";
import type { PaperLight } from "../floor/types";
import type { Pixels } from "../photo/pixels";
import { printOf } from "./print";

const SIZE = { width: 200, height: 100 };
const straight = straighten(null, SIZE); // The whole photo: 100 x 50 floor units.
const look = { floor: "#f0e0d0", print: 1 };

/** A grey photo with a darker bar from x = 80 to 120, or one in a color. It gets lighter to the right, like a wall next to a window. */
function photo({ paper = [120, 240], ink = 0.1, swap = false, color = null as number[] | null } = {}): Pixels {
  const data = new Uint8ClampedArray(SIZE.width * SIZE.height * 4).fill(255);
  for (let i = 0; i < SIZE.width * SIZE.height; i++) {
    const x = i % SIZE.width;
    const light = paper[0] + ((paper[1] - paper[0]) * (x + 0.5)) / SIZE.width;
    const isBar = x >= 80 && x < 120;
    data.fill(isBar !== swap ? light * ink : light, i * 4, i * 4 + 3);
    if (isBar && color) data.set(color, i * 4);
  }
  return { ...SIZE, data };
}
const even: PaperLight = { columns: 1, rows: 1, paper: [1], black: 0, swap: false };
/** The brightness of the paper in 50 columns. */
const measured = (from: number, to: number): PaperLight => ({ ...even, columns: 50, paper: Array.from({ length: 50 }, (_, i) => (from + ((to - from) * (i + 0.5)) / 50) / 255) });

const colorAt = (pixels: Pixels, x: number, y: number) => [...pixels.data.slice((y * pixels.width + x) * 4, (y * pixels.width + x) * 4 + 4)];

describe("printOf", () => {
  test("paper becomes exactly the floor's color, however dark the photo is", () => {
    const print = printOf(photo(), SIZE, straight, measured(120, 240), look, 4);
    expect([print.width, print.height]).toEqual([400, 200]);
    for (const x of [20, 100, 300, 380]) {
      colorAt(print, x, 100).forEach((value, i) => expect(Math.abs(value - [240, 224, 208, 255][i]), `${x}`).toBeLessThanOrEqual(3));
    }
  });

  // Else a printed green route would look like one more way out, and a red circle like something that blocks it.
  test.each([["green", [30, 150, 70]], ["red", [210, 30, 40]]])("what's printed in %s turns gray", (_, color) => {
    const [red, green, blue] = colorAt(printOf(photo({ color }), SIZE, straight, measured(120, 240), look, 4), 200, 100);
    expect(red).toBeLessThan(200);
    expect(red).toBeGreaterThan(60);
    expect(Math.abs(red / 240 - green / 224)).toBeLessThan(0.01);
    expect(Math.abs(red / 240 - blue / 208)).toBeLessThan(0.01);
  });

  test("what's printed stays where it is, and black is black", () => {
    const print = printOf(photo(), SIZE, straight, { ...measured(120, 240), black: 0.1 }, look, 4);
    expect(colorAt(print, 200, 100).slice(0, 3).every((value) => value < 6)).toBe(true);
    expect(colorAt(print, 156, 100)[0]).toBeGreaterThan(230);
    expect(colorAt(print, 164, 100)[0]).toBeLessThan(10);
  });

  test("turns a sign around that is light on dark", () => {
    const print = printOf(photo({ paper: [250, 250], swap: true }), SIZE, straight, { ...even, swap: true }, look, 4);
    expect(colorAt(print, 20, 100)[0]).toBeGreaterThan(200);
    expect(colorAt(print, 200, 100)[0]).toBeLessThan(10);
  });

  test("shows as much of it as the look wants", () => {
    const red = (print: number) => colorAt(printOf(photo({ ink: 0 }), SIZE, straight, measured(120, 240), { ...look, print }, 4), 200, 100)[0];
    expect(red(0)).toBe(240);
    expect(red(0.5)).toBe(120);
  });

  test("without a measured light it's the photo as it is", () => {
    const print = printOf(photo({ paper: [255, 255] }), SIZE, straight, null, look, 4);
    expect(colorAt(print, 20, 100)).toEqual([240, 224, 208, 255]);
  });
});
