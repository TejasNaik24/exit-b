import { describe, expect, test } from "vitest";
import { isInside } from "../floor/geometry";
import { move } from "../floor/straighten";
import type { Straight, XY } from "../floor/types";
import { DOORS, drawPlan, LEGEND, PHOTO, ROOMS, STAIRS, type MadeUpPlan } from "./madeUpPlan";
import { readPhoto } from "./read";
import { nearest, pointsOn, share } from "./testing";

// The whole way from a photo to a picture, with a building drawn in code. samples.test.ts does it with real photos.

const read = ({ pixels, sign }: MadeUpPlan) => readPhoto(pixels, PHOTO, sign);

describe("readPhoto, on a building drawn in code", () => {
  const plan = drawPlan();
  const picture = read(plan);
  const walls = picture.walls ?? [];

  test("finds the printed walls where they are", () => {
    expect(share(pointsOn(plan.walls), (p) => nearest(walls, p) < 0.6)).toBeGreaterThan(0.97);
    for (const wall of plan.walls) expect(share(pointsOn([wall]), (p) => nearest(walls, p) < 0.6)).toBeGreaterThan(0.75);
  });

  test("leaves every door open", () => {
    for (const door of DOORS) expect(nearest(walls, door)).toBeGreaterThan(0.8);
  });

  test("drops the legend, the frames, the stairs, the text and the red route", () => {
    expect(share(pointsOn(walls), (p) => nearest(plan.walls, p) < 0.8)).toBeGreaterThan(0.99);
    for (const { left, top, right, bottom } of [LEGEND, STAIRS]) {
      const isIn = ({ x, y }: XY) => x > left - 0.5 && x < right + 0.5 && y > top - 0.5 && y < bottom + 0.5;
      expect(pointsOn(walls).filter(isIn)).toEqual([]);
    }
  });

  test("measures half a hallway", () => {
    expect(picture.halfWidth).toBeGreaterThan(1.7);
    expect(picture.halfWidth).toBeLessThan(2.1);
  });

  test("draws the building's outline around the rooms, without the legend", () => {
    const outline = picture.outline ?? [];
    for (const room of ROOMS) expect(isInside(outline, room)).toBe(true);
    const middle = { x: (LEGEND.left + LEGEND.right) / 2, y: (LEGEND.top + LEGEND.bottom) / 2 };
    expect(isInside(outline, middle)).toBe(false);
  });

  /** How far the sides of the building are from level or upright, in degrees. The worst one. */
  const leanAfter = (straight: Straight) => {
    const [a, b, c, d] = [{ x: 4, y: 4 }, { x: 84, y: 4 }, { x: 84, y: 44 }, { x: 4, y: 44 }].map((p) => move(straight.toFloor, move(plan.straight.toPhoto, p)));
    const lean = (p: XY, q: XY) => Math.abs((Math.atan((q.y - p.y) / (q.x - p.x)) * 180) / Math.PI);
    return Math.max(lean(a, b), lean(d, c), 90 - lean(a, d), 90 - lean(b, c));
  };

  test("straightens the map when Gemini puts a corner in the wrong place", () => {
    const { straight, walls } = read(drawPlan({ slip: { x: 3, y: 2.5 } }));
    expect(straight.tilted).toBe(true);
    expect(leanAfter(straight)).toBeLessThan(0.5);
    expect(walls).not.toBeNull();
  });

  test("straightens the whole photo when Gemini gives neither corners nor hallways", () => {
    const sign = { ...plan.sign, mapCorners: null, youAreHere: null, nodes: [], edges: [], doors: [] };
    const { light, straight, ...rest } = read({ ...plan, sign });
    expect(light.paper).toHaveLength(light.columns * light.rows);
    expect(leanAfter(straight)).toBeLessThan(0.5);
    expect(rest).toEqual({ walls: null, halfWidth: null, outline: null });
  });

  test("turns a light drawing on black around", () => {
    const inverted = drawPlan({ isInverted: true });
    const { light, walls } = read(inverted);
    expect(picture.light.swap).toBe(false);
    expect(light.swap).toBe(true);
    expect(share(pointsOn(inverted.walls), (p) => nearest(walls ?? [], p) < 0.6)).toBeGreaterThan(0.95);
    expect(share(pointsOn(walls ?? []), (p) => nearest(inverted.walls, p) < 0.8)).toBeGreaterThan(0.97);
  });

  test("gives no walls when the outside of the building is missing", () => {
    expect(read(drawPlan({ isOpen: true }))).toMatchObject({ walls: null, outline: null });
  });
});
