import { describe, expect, test } from "vitest";
import { isInside } from "../floor/geometry";
import { move, straighten, toPixels } from "../floor/straighten";
import type { Wall } from "../floor/types";
import { reading } from "../sign/fixtures/readings";
import { findBars } from "./bars";
import { measureFit } from "./fit";
import { level } from "./level";
import { readPhoto } from "./read";
import { drawSheet, hallwaysOn } from "./sheet";
import { firstScore, hasResults, nearest, sample, type Photo } from "./testing";
import { findLines } from "./trace";

// The same as in read.test.ts, but with photos of real signs.

const [hotel, apartments, office] = await Promise.all([sample("hotel"), sample("apartments"), sample("office")]);
const read = ({ pixels, photo, sign }: Photo) => readPhoto(pixels, photo, sign);
const pictures = { hotel: read(hotel), apartments: read(apartments), office: read(office) };

/** How well the printed walls fit the reading. */
function fitOf({ pixels, photo, sign }: Photo): number {
  const straight = level(pixels, photo, straighten(sign.mapCorners, photo), false);
  const hallways = hallwaysOn(sign, photo, straight);
  return measureFit(findLines(findBars(drawSheet(pixels, photo, straight), false, hallways), hallways), hallways).score;
}

/** Degrees from level or upright, whichever is closer. */
function lean({ a, b }: Wall): number {
  const degrees = (((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI) % 90 + 90) % 90;
  return Math.min(degrees, 90 - degrees);
}
const lengthOf = ({ a, b }: Wall) => Math.hypot(b.x - a.x, b.y - a.y);

describe("the three samples", () => {
  test.each([
    ["hotel", hotel, 0.6],
    ["apartments", apartments, 0.6],
    ["office", office, 0.75],
  ] as const)("%s: the walls fit the reading and look whole", (id, photo, least) => {
    expect(fitOf(photo)).toBeGreaterThan(least);
    expect(pictures[id].walls).not.toBeNull();
    expect(pictures[id].outline).not.toBeNull();
  });

  // Measured by eye, to the middle of the walls.
  test.each([["hotel", 2.05], ["apartments", 0.85], ["office", 1.4]] as const)("%s: half a hallway is about %f units", (id, half) => {
    expect(pictures[id].halfWidth! / half).toBeGreaterThan(0.8);
    expect(pictures[id].halfWidth! / half).toBeLessThan(1.2);
  });

  test("levels the hotel, whose corners are a bit off", () => {
    const { straight, walls } = pictures.hotel;
    expect(straight.tilted).toBe(true);
    expect(straight.width / straight.depth).toBeGreaterThan(1.52);
    expect(straight.width / straight.depth).toBeLessThan(1.57);
    // Before, its left walls leaned by 5 degrees.
    const byLean = [...walls!].sort((p, q) => lean(p) - lean(q));
    const half = walls!.reduce((sum, wall) => sum + lengthOf(wall), 0) / 2;
    let length = 0;
    expect(lean(byLean.find((wall) => (length += lengthOf(wall)) >= half)!)).toBeLessThan(0.5);
  });

  // Where these texts are on the photo, [y, x] from 0 to 1000.
  test.each([
    ["room 302", [352, 306], true],
    ["room 320", [330, 696], true],
    ["room 322", [269, 811], true],
    ["room 336", [877, 784], true],
    ["room 335", [811, 662], true],
    ["room 301", [576, 317], true],
    ["room 311", [562, 524], true],
    ["the stairs on the left", [361, 257], true],
    ["the stairs at the bottom", [878, 657], true],
    ["the legend, You are here", [718, 473], false],
    ["the legend, Hydrant", [879, 462], false],
    ["the legend, Vending machine", [918, 493], false],
    ["the title", [13, 560], false],
  ] as const)("the hotel's outline and %s", (_, [y, x], isInTheBuilding) => {
    const { outline, straight } = pictures.hotel;
    expect(isInside(outline!, move(straight.toFloor, toPixels([y, x], hotel.photo)))).toBe(isInTheBuilding);
  });

  // Each is a short piece between two doors. In pixels of the photo.
  test.each([["324 and 326", 1200, 358], ["332 and 334", 1178, 700]])("the hotel's hallway wall between rooms %s", (_, x, y) => {
    const { walls, straight } = pictures.hotel;
    const upright = walls!.filter(({ a, b }) => Math.abs(a.x - b.x) < Math.abs(a.y - b.y));
    expect(nearest(upright, move(straight.toFloor, { x, y }))).toBeLessThan(0.6);
  });

  test("gives no walls when the reading belongs to another sign", () => {
    expect(readPhoto(hotel.pixels, hotel.photo, apartments.sign)).toMatchObject({ walls: null, outline: null });
  });
});

describe.skipIf(!hasResults)("other signs", () => {
  test.each(["09", "10", "11", "14", "15"])("%s: no walls, because the printed ones have gaps", async (number) => {
    expect(read(await firstScore(number))).toMatchObject({ walls: null, outline: null });
  });

  // Its hallway walls are hardly visible, and the next walls behind them are 2.4 units away instead of 1.
  test("13: no width rather than a wrong one", async () => {
    expect(read({ ...(await firstScore("13")), sign: reading("second/13").sign }).halfWidth).toBeNull();
  });
});
