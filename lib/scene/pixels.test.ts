import { expect, test } from "vitest";
import { pixelsFor } from "./pixels";

test("one pixel of the canvas is one pixel of the screen", () => {
  expect(pixelsFor({ width: 1440, height: 900 }, 1, null)).toEqual({ width: 1440, height: 900 });
  expect(pixelsFor({ width: 1440, height: 900 }, 2, null)).toEqual({ width: 2880, height: 1800 });
});

test("takes the browser's own number, because at 125% there's no exact one to work out", () => {
  expect(pixelsFor({ width: 1367.2, height: 800.8 }, 1.25, { width: 1709, height: 1001 })).toEqual({ width: 1709, height: 1001 });
});

test("never more than two for each, or a phone has to draw more than anyone sees", () => {
  expect(pixelsFor({ width: 390, height: 844 }, 3, { width: 1170, height: 2532 })).toEqual({ width: 780, height: 1688 });
});

test("is never empty", () => {
  expect(pixelsFor({ width: 0, height: 0 }, 1, { width: 0, height: 0 })).toEqual({ width: 1, height: 1 });
});
