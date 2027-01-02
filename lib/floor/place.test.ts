import { expect, test } from "vitest";
import { planOf } from "../motion/ways";
import { heightsOf } from "./building";
import { fitCamera, edgesOf, project } from "./camera";
import { isInside } from "./geometry";
import { roomFor } from "./place";
import { SAMPLE_INPUTS } from "./testing";

const screen = { width: 1440, height: 900 };
const free = { x: 40, y: 84, width: 1360, height: 760 };
const words = { x: 72, y: 500, width: 620, height: 340 };
const view = { turn: 0, tilt: 0.58, zoom: 1, focus: { x: 50, y: 30 } };

test.each(SAMPLE_INPUTS)("$name: no word covers the building", (input) => {
  const { floor } = planOf(input);
  const high = heightsOf(floor.halfWidth).low;
  const room = roomFor(floor, view, high, screen, free, words);
  const camera = fitCamera(edgesOf(floor, high), view, screen, room);
  const shape = floor.outline!.flatMap(({ x, y }) => project(camera, [x, 0, y], screen) ?? []);
  for (let x = words.x; x <= words.x + words.width; x += 20) {
    for (let y = words.y; y <= words.y + words.height; y += 20) expect(isInside(shape, { x, y })).toBe(false);
  }
});

test("the hotel has room for them in its empty corner, so it stays large and they stand below its long wing", () => {
  const { floor } = planOf(SAMPLE_INPUTS[0]);
  const room = roomFor(floor, view, heightsOf(floor.halfWidth).low, screen, free, words);
  expect(room.width).toBeGreaterThan(0.85 * free.width);
  expect(room.x).toBeLessThan(words.x + words.width);
});
