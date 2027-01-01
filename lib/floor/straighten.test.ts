import { describe, expect, test } from "vitest";
import { ALL, reading } from "../sign/fixtures/readings";
import type { Point, Sign } from "../sign/schema";
import { layFlat, move, straighten, toFlat, toPixels } from "./straighten";
import type { XY } from "./types";

const PHOTO = { width: 1600, height: 1200 };

/** What a phone camera sees of a sheet `width` x `height`, turned and tilted in front of it. */
function photograph(sheet: { width: number; height: number }, { turn, tilt, roll }: Record<"turn" | "tilt" | "roll", number>) {
  const focal = 0.75 * PHOTO.width;
  const see = (x: number, y: number): XY => {
    const [cr, sr, ct, st, cu, su] = [Math.cos(roll), Math.sin(roll), Math.cos(tilt), Math.sin(tilt), Math.cos(turn), Math.sin(turn)];
    const [x1, y1] = [x * cr - y * sr, x * sr + y * cr];
    const [y2, z2] = [y1 * ct, y1 * st];
    const [x3, z3] = [x1 * cu + z2 * su, -x1 * su + z2 * cu];
    const depth = z3 + 2.2;
    return { x: PHOTO.width / 2 + (focal * x3) / depth, y: PHOTO.height / 2 + (focal * y2) / depth };
  };
  const [w, h] = [sheet.width / 2, sheet.height / 2];
  const point = (p: XY): Point => [(p.y / PHOTO.height) * 1000, (p.x / PHOTO.width) * 1000];
  const corners: NonNullable<Sign["mapCorners"]> = {
    topLeft: point(see(-w, -h)),
    topRight: point(see(w, -h)),
    bottomRight: point(see(w, h)),
    bottomLeft: point(see(-w, h)),
  };
  return { corners, see };
}

const box = (top: number, left: number, bottom: number, right: number): NonNullable<Sign["mapCorners"]> => ({
  topLeft: [top, left],
  topRight: [top, right],
  bottomRight: [bottom, right],
  bottomLeft: [bottom, left],
});

describe("straighten", () => {
  test.each([
    { turn: 0.5, tilt: 0.2, roll: 0.05 },
    { turn: -0.6, tilt: -0.3, roll: -0.1 },
    { turn: 0, tilt: 0.7, roll: 0 },
    { turn: 0, tilt: 0, roll: 0.2 },
  ])("gives a sheet seen at an angle its true proportions back: %o", (angles) => {
    const { corners, see } = photograph({ width: 1.5, height: 0.9 }, angles);
    const straight = straighten(corners, PHOTO);
    expect(straight.tilted).toBe(true);
    expect(straight.width / straight.depth / (1.5 / 0.9)).toBeCloseTo(1, 2);
    // A point a third of the way in lands a third of the way in.
    const third = move(straight.toFloor, see(-0.25, 0.15));
    expect(third.x / straight.width).toBeCloseTo(1 / 3, 2);
    expect(third.y / straight.depth).toBeCloseTo(2 / 3, 2);
  });

  test("the longer side is always 100 units", () => {
    expect(straighten(box(100, 100, 300, 900), PHOTO)).toMatchObject({ width: 100 });
    expect(straighten(box(100, 400, 900, 500), PHOTO)).toMatchObject({ depth: 100 });
  });

  test("uses the whole photo without corners, or when they span no area", () => {
    for (const corners of [null, box(500, 500, 500, 500), box(200, 300, 800, 300)]) {
      const straight = straighten(corners, PHOTO);
      expect(straight).toMatchObject({ width: 100, depth: 75, tilted: false });
      expect(move(straight.toFloor, { x: 800, y: 600 })).toEqual({ x: 50, y: 37.5 });
    }
  });

  test("uses a plain box when the corners are crossed or mirrored", () => {
    const { topLeft, topRight, bottomRight, bottomLeft } = box(200, 200, 800, 800);
    const crossed = { topLeft, topRight, bottomRight: bottomLeft, bottomLeft: bottomRight };
    const mirrored = { topLeft: topRight, topRight: topLeft, bottomRight: bottomLeft, bottomLeft: bottomRight };
    for (const corners of [crossed, mirrored]) {
      const straight = straighten(corners, PHOTO);
      expect(straight.tilted).toBe(false);
      expect(move(straight.toFloor, { x: 320, y: 240 })).toEqual({ x: 0, y: 0 });
    }
  });

  test.each(ALL)("$name: there and back, without folding over", ({ sign, size }) => {
    const straight = straighten(sign.mapCorners, size);
    expect([...straight.toFloor, ...straight.toPhoto, straight.width, straight.depth].every(Number.isFinite)).toBe(true);
    expect(Math.max(straight.width, straight.depth)).toBeCloseTo(100);
    expect(Math.min(straight.width, straight.depth)).toBeGreaterThan(10);

    const points = [...sign.nodes.map(({ point }) => point), ...sign.doors.map(({ point }) => point)];
    for (const point of points) {
      const pixel = toPixels(point, size);
      const floor = move(straight.toFloor, pixel);
      const back = move(straight.toPhoto, floor);
      expect(Math.hypot(back.x - pixel.x, back.y - pixel.y)).toBeLessThan(0.5);
      // Turning right in the photo is turning right on the floor.
      const right = move(straight.toFloor, { x: pixel.x + 1, y: pixel.y });
      const down = move(straight.toFloor, { x: pixel.x, y: pixel.y + 1 });
      expect((right.x - floor.x) * (down.y - floor.y) - (right.y - floor.y) * (down.x - floor.x)).toBeGreaterThan(0);
    }
  });

  test("doesn't trust the corners of the warped, the steep and the slanted sign", () => {
    const boxes = ALL.filter(({ sign, size }) => !straighten(sign.mapCorners, size).tilted).map(({ name }) => name.slice(0, 9));
    expect(boxes).toEqual(["first/14-", "first/15-", "second/13", "made-up/n"]);
  });

  test("the hotel keeps the proportions measured before", () => {
    const { sign, size } = reading("second/01");
    const { width, depth } = straighten(sign.mapCorners, size);
    expect(width / depth).toBeCloseTo(1.587, 2);
  });
});

describe("layFlat", () => {
  test.each(ALL)("$name: lays the photo down upright, with the map where the floor will be", ({ sign, size }) => {
    const straight = straighten(sign.mapCorners, size);
    const matrix = layFlat(straight);
    const [o, x, y] = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 100 }].map((p) => move(matrix, p));
    // Not turned, not mirrored, not stretched.
    expect(x.y - o.y).toBeCloseTo(0);
    expect(y.x - o.x).toBeCloseTo(0);
    expect(x.x - o.x).toBeCloseTo(y.y - o.y);
    expect(x.x - o.x).toBeGreaterThan(0);

    const corners = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => ({ x: u * straight.width, y: v * straight.depth }));
    const inPhoto = corners.map((corner) => move(matrix, move(straight.toPhoto, corner)));
    const middle = (points: { x: number; y: number }[]) => [points.reduce((sum, p) => sum + p.x, 0) / 4, points.reduce((sum, p) => sum + p.y, 0) / 4];
    expect(middle(inPhoto)).toEqual(middle(corners).map((value) => expect.closeTo(value)));
  });

  test.each(ALL)("$name: what Gemini saw lies on the same spot of the photo", ({ sign, size }) => {
    const straight = straighten(sign.mapCorners, size);
    const flat = toFlat(straight);
    for (const { point } of sign.nodes) {
      const pixel = toPixels(point, size);
      const [there, direct] = [move(flat, move(straight.toFloor, pixel)), move(layFlat(straight), pixel)];
      expect(Math.hypot(there.x - direct.x, there.y - direct.y)).toBeLessThan(0.001);
    }
  });
});
