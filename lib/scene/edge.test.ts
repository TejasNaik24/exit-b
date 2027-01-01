import { describe, expect, test } from "vitest";
import { measureEdge } from "./edge";

const region = { x: -10, y: -10, width: 60, height: 40 };
const at = (map: Float32Array, columns: number, rows: number, x: number, y: number) =>
  map[Math.round(((y - region.y) / region.height) * rows - 0.5) * columns + Math.round(((x - region.x) / region.width) * columns - 0.5)];

describe("measureEdge", () => {
  // 1 unit per cell, so the middle of a cell is at .5
  const [columns, rows] = [60, 40];
  const room = [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 20 }, { x: 0, y: 20 }];

  test("is how far it is to the building's edge. Outside it's below zero", () => {
    const map = measureEdge(room, region, columns, rows);
    expect(at(map, columns, rows, 20.5, 10.5)).toBeCloseTo(9.5);
    expect(at(map, columns, rows, 0.5, 10.5)).toBeCloseTo(0.5);
    expect(at(map, columns, rows, -4.5, 10.5)).toBeCloseTo(-4.5);
    expect(at(map, columns, rows, 44.5, 24.5)).toBeCloseTo(-Math.hypot(4.5, 4.5));
  });

  test("works for a building with a corner cut out", () => {
    const outline = [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 10 }, { x: 20, y: 10 }, { x: 20, y: 20 }, { x: 0, y: 20 }];
    const map = measureEdge(outline, region, columns, rows);
    expect(at(map, columns, rows, 30.5, 15.5)).toBeCloseTo(-5.5);
    expect(at(map, columns, rows, 10.5, 15.5)).toBeCloseTo(4.5);
  });
});
