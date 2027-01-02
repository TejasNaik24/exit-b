import { describe, expect, test } from "vitest";
import { fitCamera, project } from "../floor/camera";
import type { XYZ } from "../floor/types";
import { flyTo, type Stand } from "./flight";

const screen = { width: 1440, height: 900 };
const points: XYZ[] = [[0, 0, 0], [100, 0, 0], [0, 0, 65], [100, 0, 65]];
const above = fitCamera(points, { turn: 0.2, tilt: 0.7, zoom: 1, focus: { x: 50, y: 30 } }, screen, { x: 40, y: 60, width: 1300, height: 700 });
const stand: Stand = { at: { x: 65, y: 34 }, angle: Math.PI, eye: 2.9, pitch: -0.04 };
const dot = (p: XYZ, q: XYZ) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];

describe("the flight from above into the hallway", () => {
  test("starts exactly where the camera was and ends at eye height, looking along the hallway", () => {
    expect(flyTo(above, stand, 0, screen)).toBe(above);
    const end = flyTo(above, stand, 1, screen);
    expect(end.position[0]).toBeCloseTo(65);
    expect(end.position[1]).toBeCloseTo(2.9);
    expect(end.position[2]).toBeCloseTo(34);
    expect(-end.back[0]).toBeCloseTo(-Math.cos(0.04));
    const ahead = project(end, [45, 2.9, 34], screen)!;
    expect(ahead.x).toBeCloseTo(720);
  });
  test("the hallway can be beside the words", () => {
    const ahead = (middle: number) => project(flyTo(above, stand, 1, screen, middle), [45, 2.9, 34], screen)!;
    expect(ahead(0.65).x).toBeCloseTo(936);
    expect(ahead(0.65).y).toBeCloseTo(ahead(0.5).y);
  });
  test("never jumps, and stays upright", () => {
    let before = flyTo(above, stand, 0, screen);
    for (let i = 1; i <= 400; i++) {
      const now = flyTo(above, stand, i / 400, screen);
      expect(Math.hypot(...now.position.map((value, k) => value - before.position[k]))).toBeLessThan(3);
      expect(dot(now.back, before.back)).toBeGreaterThan(0.995);
      expect(Math.abs(now.right[1])).toBeLessThan(1e-9);
      expect(dot(now.right, now.back)).toBeCloseTo(0);
      expect(dot(now.up, now.up)).toBeCloseTo(1);
      before = now;
    }
  });
  test("is over the hallway before it gets down between the walls", () => {
    for (let i = 0; i <= 400; i++) {
      const { position: [x, high, y] } = flyTo(above, stand, i / 400, screen);
      if (high < 6) expect(Math.abs(y - 34)).toBeLessThan(0.9);
      if (high < 6) expect(Math.abs(x - 65)).toBeLessThan(4);
    }
  });
});
