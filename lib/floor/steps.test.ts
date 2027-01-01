import { describe, expect, test } from "vitest";
import { planOf } from "../motion/ways";
import { edgesOf, fitCamera, MAX_ZOOM, project } from "./camera";
import { distance } from "./geometry";
import { alongLine } from "./line";
import { stepAt, stretchOf } from "./steps";
import { INPUTS, SAMPLE_INPUTS } from "./testing";
import type { Camera, Line, XY } from "./types";

const SCREEN = { width: 1440, height: 900 };
const FREE = { x: 420, y: 60, width: 980, height: 800 };
const linesOf = (input: (typeof INPUTS)[number]) => {
  const { floor, ways } = planOf(input);
  return [ways.normal.way, ways.blocked.way].flatMap((line) => (line ? [{ floor, line }] : []));
};
const on = (camera: Camera, line: Line, along: number) => {
  const { at } = alongLine(line, along);
  return project(camera, [at.x, 0, at.y], SCREEN)!;
};

describe("the part of the way that belongs to a step", () => {
  test.each(INPUTS)("$name: every step has one, also the last one, where you've arrived", (input) => {
    for (const { line } of linesOf(input)) {
      const parts = line.stretches.map((_, i) => stretchOf(line, i));
      for (const [from, to] of parts) expect(to - from).toBeGreaterThan(0.5);
      expect(parts[0][0]).toBe(0);
      const [from, to] = parts[parts.length - 1];
      expect(to).toBe(line.length);
      expect(to - from).toBeLessThanOrEqual(6);
      // You arrive at the end of the last hallway, not around the corner before it.
      expect(from).toBeGreaterThan(parts[parts.length - 2][0]);
    }
  });
});

describe("pointing at the way", () => {
  const turns = Array.from({ length: 24 }, (_, i) => (i * Math.PI) / 12);
  const views = SAMPLE_INPUTS.flatMap((input) => linesOf(input).flatMap(({ floor, line }) => turns.map((turn) => {
    const camera = fitCamera(edgesOf(floor, 3), { turn, tilt: 0.58, zoom: 1, focus: floor.start! }, SCREEN, FREE);
    return { name: `${input.name} ${Math.round((turn * 180) / Math.PI)}°`, line, camera };
  })));
  const last = ({ stretches }: Line) => stretches.length - 1;

  test.each(views)("$name: finds the step", ({ line, camera }) => {
    const arrived = stretchOf(line, last(line));
    line.stretches.forEach((_, step) => {
      const [from, to] = stretchOf(line, step);
      const middle = (from + (step === last(line) ? to : Math.min(to, arrived[0]))) / 2;
      expect(stepAt(on(camera, line, middle), line, camera, SCREEN)).toBe(step);
    });
  });

  test("a little beside it still counts, further away doesn't", () => {
    const [{ floor, line }] = linesOf(SAMPLE_INPUTS[0]); // The hotel's way to Exit A is straight.
    const camera = fitCamera(edgesOf(floor, 3), { turn: 0, tilt: 0.58, zoom: 1, focus: floor.start! }, SCREEN, FREE);
    const { x, y } = on(camera, line, line.length / 2);
    const beside = (pixels: number): XY => ({ x, y: y + pixels });
    expect([0, 10, -10].map((pixels) => stepAt(beside(pixels), line, camera, SCREEN))).toEqual([0, 0, 0]);
    expect([40, -40].map((pixels) => stepAt(beside(pixels), line, camera, SCREEN))).toEqual([null, null]);
  });

  test("zoomed in, the whole line counts, as wide as it is", () => {
    const [{ floor, line }] = linesOf(SAMPLE_INPUTS[0]);
    const { at } = alongLine(line, line.length / 2);
    const home = { turn: 0, tilt: 0.58, zoom: 1, focus: at };
    const camera = fitCamera(edgesOf(floor, 3), { ...home, zoom: MAX_ZOOM }, SCREEN, FREE, home);
    const beside = (right: number) => project(camera, [at.x, 0, at.y + right], SCREEN)!;
    expect(distance(beside(0), beside(0.9))).toBeGreaterThan(25);
    expect([-0.9, 0.9].map((right) => stepAt(beside(right), line, camera, SCREEN, 1))).toEqual([0, 0]);
    expect([-1.8, 1.8].map((right) => stepAt(beside(right), line, camera, SCREEN, 1))).toEqual([null, null]);
  });
});
