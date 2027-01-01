import { describe, expect, test } from "vitest";
import { center } from "./center";
import type { Wall, XY } from "./types";

const wall = (x1: number, y1: number, x2: number, y2: number): Wall => ({ a: { x: x1, y: y1 }, b: { x: x2, y: y2 } });
const places = (all: Record<string, [number, number]>) => new Map(Object.entries(all).map(([id, [x, y]]): [string, XY] => [id, { x, y }]));

describe("center", () => {
  test("slides a hallway that runs on a wall to where it has the most room", () => {
    // The hallway is between y 9.9 and 12. Gemini saw it almost on the upper wall.
    const moved = center(places({ A: [0, 10], B: [30, 10] }), [["A", "B"]], [wall(0, 9.9, 30, 9.9), wall(0, 12, 30, 12)], 1);
    expect(moved.get("A")!.y).toBeCloseTo(10.9, 1);
    expect(moved.get("B")).toEqual({ x: 30, y: moved.get("A")!.y });
  });

  test("finds room for the whole hallway when it gets narrower halfway", () => {
    // As on the apartments sign: the upper wall steps down by 0.8, the lower one by 1.2.
    const walls = [wall(0, 9.2, 15, 9.2), wall(15, 10, 30, 10), wall(0, 11, 15, 11), wall(15, 12.2, 30, 12.2)];
    const { y } = center(places({ A: [0, 10], B: [30, 10] }), [["A", "B"]], walls, 1).get("A")!;
    expect(y).toBeCloseTo(10.5, 1);
  });

  test("leaves a hallway alone that has enough room", () => {
    const before = places({ A: [0, 10], B: [30, 10] });
    expect(center(before, [["A", "B"]], [wall(0, 8.9, 30, 8.9), wall(0, 12, 30, 12)], 1)).toEqual(before);
    expect(center(before, [["A", "B"]], [], 1)).toEqual(before);
  });

  test("goes through the middle of a door, even if there's more room beside it", () => {
    // As on the hotel sign: behind the door is a wide stairwell, and the door is close to one of its walls.
    const before = places({ A: [0, 10], B: [30, 10] });
    const walls = [wall(0, 8, 30, 8), wall(0, 15, 30, 15)];
    expect(center(before, [["A", "B"]], walls, 2).get("A")!.y).toBe(10);
    expect(center(before, [["A", "B"]], walls, 2, () => ({ x: 12, y: 9.1 }))).toEqual(places({ A: [0, 9.1], B: [30, 9.1] }));
    // But not into a wall, and not far away.
    expect(center(before, [["A", "B"]], walls, 2, () => ({ x: 12, y: 8.2 })).get("A")!.y).toBe(10);
  });

  test("only looks at walls that run along it, and next to it", () => {
    const before = places({ A: [0, 10], B: [30, 10] });
    const walls = [wall(5, 5, 5, 15), wall(40, 10.1, 60, 10.1), wall(10, 10.1, 10.5, 10.1)];
    expect(center(before, [["A", "B"]], walls, 1)).toEqual(before);
  });

  test("hallways in one line move together, and the ones that leave it stay upright", () => {
    const moved = center(
      places({ A: [0, 10], B: [30, 10], C: [60, 10], D: [30, 40] }),
      [["A", "B"], ["B", "C"], ["B", "D"]],
      [wall(0, 9.8, 20, 9.8), wall(0, 12, 60, 12)],
      1,
    );
    expect(moved.get("A")!.y).toBeGreaterThan(10.5);
    expect(new Set(["A", "B", "C"].map((id) => moved.get(id)!.y)).size).toBe(1);
    expect(moved.get("B")!.x).toBe(moved.get("D")!.x);
    expect(moved.get("D")!.y).toBe(40);
  });

  test("when no straight line fits, one hallway leans and the others stay straight", () => {
    // The hallway steps down after x = 40, by more than it is wide on each side.
    const walls = [wall(0, 9.3, 40, 9.3), wall(0, 10.8, 20, 10.8), wall(40, 10, 60, 10), wall(40, 12.2, 60, 12.2)];
    const moved = center(places({ A: [0, 10], B: [20, 10], C: [60, 10] }), [["A", "B"], ["B", "C"]], walls, 0.75);
    expect(moved.get("A")!.y).toBe(moved.get("B")!.y);
    expect(moved.get("A")!.y).toBeCloseTo(10.05, 1);
    expect(moved.get("C")!.y).toBeCloseTo(10.75, 1);
    expect(moved.get("C")!.x).toBe(60);
  });

  test("stays between its own two walls, even if there's more room behind one of them", () => {
    // As on the apartments sign, right of the elevators. Above the upper wall there are only rooms.
    const walls = [wall(0, 8.84, 15, 8.84), wall(0, 10.77, 15, 10.77), wall(15, 9.94, 30, 9.94), wall(15, 12.01, 30, 12.01)];
    const moved = center(places({ A: [0, 10], B: [15, 10], C: [30, 10] }), [["A", "B"], ["B", "C"]], walls, 0.73);
    for (const { y } of moved.values()) expect(y).toBeCloseTo((9.94 + 10.77) / 2, 1);
  });

  test("never moves far, even if there's more room further away", () => {
    const moved = center(places({ A: [0, 10], B: [30, 10] }), [["A", "B"]], [wall(0, 9, 30, 9), wall(0, 10.2, 30, 10.2), wall(0, 20, 30, 20)], 3);
    expect(Math.abs(moved.get("A")!.y - 10)).toBeLessThanOrEqual(1);
  });
});
