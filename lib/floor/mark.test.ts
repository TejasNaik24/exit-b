import { describe, expect, test } from "vitest";
import { planOf } from "../motion/ways";
import { fitCamera, project } from "./camera";
import { spotAt } from "./doors";
import { distance, isInside } from "./geometry";
import { firstMark, moveMark } from "./mark";
import { INPUTS } from "./testing";

const SCREEN = { width: 1440, height: 900 };
const PLANS = INPUTS.map((input) => ({ name: input.name, floor: planOf(input).floor }));
const cameraOf = (turn: number, tilt: number) =>
  fitCamera([[0, 0, 0], [100, 0, 60]], { turn, tilt, zoom: 1, focus: { x: 50, y: 30 } }, SCREEN, { x: 0, y: 0, ...SCREEN });
const FIELD = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 60 }, { x: 0, y: 60 }];

describe("the mark for someone who says where they are", () => {
  test.each(PLANS)("$name: starts in a hallway, so the keys have somewhere to go from", ({ floor }) => {
    const mark = firstMark(floor);
    expect(isInside(floor.outline, mark)).toBe(true);
    expect(spotAt(mark, floor.hallways).away).toBeLessThan(0.01);
  });

  test("moves the way the arrow points on the screen, however the floor is turned", () => {
    const from = { x: 50, y: 30 };
    for (const turn of [0, 0.7, 2, 3.1, 4.6]) for (const tilt of [0, 0.58, 1.2]) {
      const camera = cameraOf(turn, tilt);
      const on = ({ x, y }: { x: number; y: number }) => project(camera, [x, 0, y], SCREEN)!;
      for (const [key, x, y] of [["ArrowLeft", -1, 0], ["ArrowRight", 1, 0], ["ArrowUp", 0, -1], ["ArrowDown", 0, 1]] as const) {
        const to = moveMark(from, key, camera, SCREEN, FIELD);
        expect(distance(from, to)).toBeCloseTo(3);
        const [p, q] = [on(from), on(to)];
        const [dx, dy] = [q.x - p.x, q.y - p.y];
        expect((dx * x + dy * y) / Math.hypot(dx, dy)).toBeGreaterThan(0.99);
      }
    }
  });

  test("never leaves the building", () => {
    const camera = cameraOf(0, 0.58);
    expect(moveMark({ x: 99, y: 30 }, "ArrowRight", camera, SCREEN, FIELD)).toEqual({ x: 99, y: 30 });
    expect(moveMark({ x: 50, y: 1 }, "ArrowUp", camera, SCREEN, FIELD)).toEqual({ x: 50, y: 1 });
    expect(moveMark({ x: 50, y: 1 }, "ArrowDown", camera, SCREEN, FIELD).y).toBeCloseTo(4, 1);
  });
});
