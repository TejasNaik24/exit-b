import { describe, expect, test } from "vitest";
import { move } from "../floor/straighten";
import type { PaperLight, XY } from "../floor/types";
import { drawPlan, PHOTO, ROOMS } from "./madeUpPlan";
import { readPaper } from "./paper";
import type { Pixels } from "./pixels";

/** How bright a place is compared with the paper around it, the way the floor draws it. 1 is bare paper. */
function evenedOut({ data, width }: Pixels, { columns, rows, paper, swap }: PaperLight, { x, y }: XY): number {
  const i = (Math.floor(y) * width + Math.floor(x)) * 4;
  const grey = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
  const column = Math.min(columns - 1, Math.floor((x / PHOTO.width) * columns));
  const row = Math.min(rows - 1, Math.floor((y / PHOTO.height) * rows));
  return (swap ? 1 - grey : grey) / paper[row * columns + column];
}

describe("readPaper", () => {
  const plan = drawPlan();
  const light = readPaper(plan.pixels, PHOTO, plan.sign);

  test("has a tile for every 40 pixels of the whole photo, each from 0 to 1", () => {
    expect(light).toMatchObject({ columns: 40, rows: 25, swap: false });
    expect(light.paper).toHaveLength(1000);
    expect(light.paper.every((value) => value > 0 && value <= 1)).toBe(true);
  });

  test("follows the light, so bare paper comes out even", () => {
    const bare = [...ROOMS.map((room) => move(plan.straight.toPhoto, room)), { x: 60, y: 60 }, { x: 1540, y: 900 }, { x: 500, y: 120 }];
    for (const place of bare) {
      expect(evenedOut(plan.pixels, light, place)).toBeGreaterThan(0.94);
      expect(evenedOut(plan.pixels, light, place)).toBeLessThan(1.06);
    }
  });

  test("knows how dark the ink is", () => {
    // Ink of 45 on paper of 238.
    expect(light.black).toBeGreaterThan(0.12);
    expect(light.black).toBeLessThan(0.28);
  });

  test("gives a smaller copy of the photo the same tiles", () => {
    const { data } = plan.pixels;
    const half = new Uint8ClampedArray(800 * 500 * 4);
    for (let y = 0; y < 500; y++) for (let x = 0; x < 800; x++) for (let c = 0; c < 4; c++) half[(y * 800 + x) * 4 + c] = data[(y * 2 * 1600 + x * 2) * 4 + c];
    const small = readPaper({ width: 800, height: 500, data: half }, PHOTO, plan.sign);
    expect(small).toMatchObject({ columns: 40, rows: 25, swap: false });
    small.paper.forEach((value, i) => expect(value).toBeCloseTo(light.paper[i], 1));
  });

  test("turns white lines on black around", () => {
    const inverted = drawPlan({ isInverted: true });
    const light = readPaper(inverted.pixels, PHOTO, inverted.sign);
    expect(light.swap).toBe(true);
    for (const room of ROOMS) {
      const even = evenedOut(inverted.pixels, light, move(inverted.straight.toPhoto, room));
      expect(even).toBeGreaterThan(0.94);
      expect(even).toBeLessThan(1.06);
    }
    expect(light.black).toBeLessThan(0.5);
  });

  test("isn't fooled by the reflection of a lamp on a sign in a dim room", () => {
    const { data } = plan.pixels;
    const dim = data.map((value, i) => {
      if (i % 4 === 3) return value;
      const [x, y] = [(i >> 2) % PHOTO.width, Math.floor((i >> 2) / PHOTO.width)];
      const lamp = Math.exp(-((x - 800) ** 2 + (y - 500) ** 2) / 170 ** 2);
      return 0.4 * value + 300 * lamp ** 2;
    });
    expect(readPaper({ ...PHOTO, data: dim }, PHOTO, plan.sign).swap).toBe(false);
  });

  test("reads the whole photo when Gemini gave no corners", () => {
    const light = readPaper(plan.pixels, PHOTO, { ...plan.sign, mapCorners: null });
    expect(light).toMatchObject({ columns: 40, rows: 25, swap: false });
  });
});
