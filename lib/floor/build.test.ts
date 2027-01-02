import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { readPhoto } from "../photo/read";
import { sample } from "../photo/testing";
import { type GoogleEvent, wordsIn } from "../reading/google";
import type { Recorded } from "../reading/rhythm";
import { crop } from "../sign/fixtures/crop";
import { reading } from "../sign/fixtures/readings";
import { findRoute } from "../sign/route";
import { parseSign } from "../sign/schema";
import { buildFloor } from "./build";
import { distance, fromLine } from "./geometry";
import { move, straighten, toPixels } from "./straighten";
import { HOTEL_DOORS, inHotel, INPUTS, isClear, signWith, SIZE } from "./testing";
import type { Floor, Wall, XY } from "./types";
import { wayThrough } from "./way";

const floors = INPUTS.map((one) => ({ ...one, floor: buildFloor(one.sign, one.size, one.picture) }));
const withoutPicture = floors.filter(({ picture }) => picture === null);
const floorOf = (name: string) => floors.find((one) => one.name.startsWith(name))!;

const samples = () => floors.filter(({ picture }) => picture !== null);

const length = ({ a, b }: Wall) => distance(a, b);
/** Nobody bumps into a wall in this opening. */
const isOpen = (walls: Wall[], { at, angle }: { at: XY; angle: number }, half = 0.3) => {
  const end = (way: number): XY => ({ x: at.x + Math.cos(angle) * half * way, y: at.y + Math.sin(angle) * half * way });
  return isClear(walls, { a: end(-1), b: end(1) }, 0.3);
};
const toHallway = (floor: Floor, p: XY) =>
  Math.min(...floor.hallways.map((hallway) => {
    const { along, right } = fromLine(p, hallway);
    const past = Math.max(0, -along, along - length(hallway));
    return Math.hypot(past, right);
  }));

describe("buildFloor", () => {
  test.each(floors)("$name: every number is a real number", ({ floor }) => {
    const numbers: number[] = [];
    JSON.stringify(floor, (_, value) => {
      if (typeof value === "number") numbers.push(value);
      return value;
    });
    expect(numbers.length).toBeGreaterThan(20);
    expect(numbers.every(Number.isFinite)).toBe(true);
  });

  test.each(floors)("$name: every hallway is clear, and every door and exit is open", ({ floor }) => {
    for (const hallway of floor.hallways) {
      const way = wayThrough(hallway, floor.exits);
      for (const [i, b] of way.slice(1).entries()) expect(isClear(floor.walls, { a: way[i], b }, 0.3, -0.3)).toBe(true);
    }
    for (const door of [...floor.doors, ...floor.exits]) expect(isOpen(floor.walls, door)).toBe(true);
  });

  test.each(floors)("$name: doors stay in order, and exits keep their facts", ({ sign, floor }) => {
    expect(floor.doors).toHaveLength(sign.doors.length);
    const places = sign.nodes.filter(({ kind }) => ["exit", "stairs", "elevator", "refuge"].includes(kind));
    expect(floor.exits.map(({ id, kind, name, needsStairs }) => ({ id, kind, label: name, needsStairs }))).toEqual(
      places.map(({ id, kind, label, needsStairs }) => ({ id, kind, label, needsStairs })),
    );
  });

  test.each(floors)("$name: everything stays close to where Gemini saw it", ({ floor }) => {
    floor.hallways.forEach(({ a, b }, i) => {
      expect(distance(a, floor.seen.hallways[i][0])).toBeLessThanOrEqual(2);
      expect(distance(b, floor.seen.hallways[i][1])).toBeLessThanOrEqual(2);
    });
    floor.doors.forEach(({ at }, i) => expect(distance(at, floor.seen.doors[i])).toBeLessThanOrEqual(7));
    floor.exits.forEach(({ place }, i) => expect(distance(place, floor.seen.exits[i])).toBeLessThanOrEqual(5));
  });
});

describe("the plate", () => {
  test.each(withoutPicture)("$name: is the map's own rectangle when the building's shape isn't known, and holds everything", ({ floor }) => {
    const [xs, ys] = [floor.outline.map(({ x }) => x), floor.outline.map(({ y }) => y)];
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    expect(floor.outline).toEqual([{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }]);
    const { width, depth } = floor.straight;
    const everything = [{ x: 0, y: 0 }, { x: width, y: depth }, ...floor.walls.flatMap(({ a, b }) => [a, b]), ...floor.exits.map(({ at }) => at), ...(floor.start ? [floor.start] : [])];
    for (const { x, y } of everything) expect(x >= left && x <= right && y >= top && y <= bottom).toBe(true);
    // Walls don't hang over its edge.
    for (const { a, b } of floor.walls) for (const { x, y } of [a, b]) expect(Math.min(x - left, right - x, y - top, bottom - y)).toBeGreaterThanOrEqual(1);
  });

  test("holds the doors too, even if Gemini's corners are a bit too far in", () => {
    const { sign, size } = reading("first/10");
    const { topLeft, bottomLeft, ...right } = sign.mapCorners!;
    const further = ([y, x]: [number, number]): [number, number] => [y, x + 20];
    const { outline, doors } = buildFloor({ ...sign, mapCorners: { ...right, topLeft: further(topLeft), bottomLeft: further(bottomLeft) } }, size, null);
    const edge = Math.min(...outline.map(({ x }) => x));
    for (const { at } of doors) expect(at.x).toBeGreaterThan(edge);
  });

  test("is the building's shape when the photo shows it, and reaches a little past the outer walls", () => {
    const { sign, size } = reading("second/01");
    const at = (points: [number, number][]) => points.map(([x, y]) => ({ x, y }));
    const outline = at([[0, 0], [100, 0], [100, 40], [60, 40], [60, 60], [0, 60]]);
    const picture = { straight: straighten(sign.mapCorners, size), light: null!, walls: [], halfWidth: 2, outline };
    const round = (shape: XY[]) => shape.map(({ x, y }) => ({ x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 }));
    expect(round(buildFloor(sign, size, picture).outline)).toEqual(at([[-0.8, -0.8], [100.8, -0.8], [100.8, 40.8], [60.8, 40.8], [60.8, 60.8], [-0.8, 60.8]]));
    // The same, no matter which way around it's listed.
    expect(buildFloor(sign, size, { ...picture, outline: [...outline].reverse() }).outline).toHaveLength(6);
    expect(Math.min(...buildFloor(sign, size, { ...picture, outline: [...outline].reverse() }).outline.map(({ x }) => x))).toBeCloseTo(-0.8);
  });
});

describe("how wide the hallways are", () => {
  test("the printed walls come first", () => {
    const { sign, size } = reading("first/01");
    const picture = { straight: straighten(sign.mapCorners, size), light: null!, walls: null, halfWidth: 2.1, outline: null };
    expect(buildFloor(sign, size, picture).halfWidth).toBe(2.1);
  });

  test("then the doors, if at least five agree", () => {
    expect(floorOf("first/01").floor.halfWidth).toBeCloseTo(2.38, 1);
    expect(floorOf("second/01").floor.halfWidth).toBeCloseTo(1.9, 1);
  });

  test("else the usual width", () => {
    // No doors, three doors, and nine that don't agree.
    for (const name of ["second/02", "first/08", "first/10"]) expect(floorOf(name).floor.halfWidth).toBe(1.5);
  });
});

describe("where you stand", () => {
  test.each(floors)("$name: in the hallway, or on the dot if you first have to get there", ({ sign, size, floor }) => {
    if (!sign.youAreHere) {
      expect(floor.start).toBeNull();
      expect(floor.seen.start).toBeNull();
      return;
    }
    const dot = move(floor.straight.toFloor, toPixels(sign.youAreHere, size));
    expect(floor.seen.start).toEqual(dot);
    const route = findRoute(sign, size);
    if (route?.offHallway) expect(floor.start).toEqual(dot);
    else expect(toHallway(floor, floor.start!)).toBeLessThan(0.01);
  });

  test("nothing stands between you and the hallway", () => {
    for (const name of ["first/04", "first/05", "first/14", "second/04", "second/11", "made-up/openArea"]) {
      const { floor } = floorOf(name);
      expect(distance(floor.start!, floor.entry!)).toBeGreaterThan(2);
      expect(toHallway(floor, floor.entry!)).toBeLessThan(0.01);
      expect(isClear(floor.walls, { a: floor.start!, b: floor.entry! }, 0.5)).toBe(true);
    }
  });

  test("without a way out you still see where you are", () => {
    const { floor } = floorOf("made-up/noWayOut");
    expect(toHallway(floor, floor.start!)).toBeLessThan(0.01);
  });
});

describe("exits", () => {
  test("look the way you walk out", () => {
    const { floor } = floorOf("second/12");
    const angles = new Map(floor.exits.map(({ id, angle }) => [id, Math.round((angle * 180) / Math.PI)]));
    expect(angles.get("E4")).toBe(-90); // up
    expect(angles.get("E1")).toBe(90); // down
  });

  test("sit in the wall when Gemini saw them in the middle of a hallway", () => {
    // A hallway from left to right, and an exit only 1 unit below its middle.
    const sign = signWith({ A: [100, 300], J: [500, 300], B: [900, 300], E: [500, 316] }, "A-J J-B J-E", { exits: ["E"] });
    const { exits } = buildFloor(sign, SIZE, null);
    expect(exits[0].at.x).toBeCloseTo(50);
    expect(exits[0].at.y).toBeCloseTo((300 / 1000) * 62.5 + 1.5);
  });
});

// The sign says "take the stairs", so the door is the one to the stairs, and not one in the outer wall.
describe("the way to the stairs", () => {
  /** The printed doorways, measured by hand: the middle of each gap, in pixels of the photo. */
  const DOORWAYS = [
    { sample: "hotel", exit: "E1", at: { x: 462, y: 367 }, out: 180 },
    { sample: "hotel", exit: "E2", at: { x: 1130, y: 727 }, out: 180 },
    { sample: "apartments", exit: "E1", at: { x: 639, y: 303 }, out: 180 },
    { sample: "apartments", exit: "E2", at: { x: 475, y: 273 }, out: -90 },
  ];
  const turnBetween = (p: number, q: number) => Math.abs(Math.atan2(Math.sin(p - q), Math.cos(p - q)));

  test.each(DOORWAYS)("$sample $exit: its door stands in the printed doorway", ({ sample: name, exit: id, at, out }) => {
    const { floor } = floorOf(`sample/${name}`);
    const exit = floor.exits.find((one) => one.id === id)!;
    expect(distance(exit.at, move(floor.straight.toFloor, at))).toBeLessThan(0.9);
    expect(turnBetween(exit.angle, (out * Math.PI) / 180)).toBeLessThan(0.05);
    expect(exit.width).toBeGreaterThan(1.1);
    expect(exit.width).toBeLessThan(3.5);
    // The way goes on behind it.
    expect(distance(exit.at, exit.place)).toBeGreaterThan(1.5);
  });

  test("nobody walks out of the third floor into the air", () => {
    const { floor } = floorOf("sample/hotel");
    // The outer wall behind Exit A's stairs, and the one behind Exit B's.
    for (const out of [{ a: { x: 9, y: 19 }, b: { x: 3, y: 19 } }, { a: { x: 64, y: 64 }, b: { x: 58, y: 64 } }]) {
      expect(isClear(floor.walls, out, 0.3)).toBe(false);
    }
  });

  // Gemini sees a sign a little differently each time.
  test("also with other readings of the same signs", async () => {
    const live = (JSON.parse(readFileSync("lib/reading/fixtures/hotel-live.json", "utf8")) as Recorded[])
      .map(({ event }) => wordsIn(event as GoogleEvent))
      .map((words) => (words?.from === "answer" ? words.text : ""))
      .join("");
    const others = [
      { sample: "hotel", sign: crop(reading("first/01").sign, "hotel", 900) },
      { sample: "hotel", sign: crop(parseSign(JSON.parse(live)), "hotel", 900) },
      { sample: "apartments", sign: crop(reading("first/02").sign, "apartments", 688) },
    ] as const;
    for (const { sample: name, sign } of others) {
      const { pixels, photo } = await sample(name);
      const floor = buildFloor(sign, photo, readPhoto(pixels, photo, sign));
      for (const doorway of DOORWAYS.filter((one) => one.sample === name)) {
        const at = move(floor.straight.toFloor, doorway.at);
        const exit = floor.exits.reduce((best, one) => (distance(one.at, at) < distance(best.at, at) ? one : best));
        expect(distance(exit.at, at)).toBeLessThan(0.9);
        expect(turnBetween(exit.angle, (doorway.out * Math.PI) / 180)).toBeLessThan(0.05);
        expect(exit.isWayOut).toBe(true);
      }
    }
  });

  test.each(floors)("$name: every exit without stairs behind it keeps its door where the way ends", ({ floor }) => {
    for (const { at, place, corners, needsStairs, kind } of floor.exits) {
      if (needsStairs || kind === "stairs") continue;
      expect(place).toEqual(at);
      expect(corners).toEqual([]);
    }
  });
});

// One color means "way out" and nothing else. So the floor has to know what is one.
test("other stairs, elevators and refuges aren't ways out, unless a printed route ends at the stairs", () => {
  const waysOut = (name: string) => floorOf(name).floor.exits.filter(({ isWayOut }) => isWayOut).map(({ id }) => id);
  expect(floorOf("first/10").floor.exits.map(({ id }) => id)).toEqual(["E1", "E2", "S1", "S2", "S3", "S4"]);
  expect(waysOut("first/10")).toEqual(["E1", "E2"]);
  expect(waysOut("second/01")).toEqual(["E1", "E2"]); // Not its elevator.
  const { sign, size } = reading("first/10");
  const printed = { ...sign, printedRoutes: [...sign.printedRoutes, { label: null, nodeIds: ["J2", "S1"] }] };
  expect(buildFloor(printed, size, null).exits.filter(({ isWayOut }) => isWayOut).map(({ id }) => id)).toEqual(["E1", "E2", "S1"]);
});

test("an exit sits in the outer wall, even if Gemini saw it at the tip of the printed arrow", () => {
  const { sign, size } = reading("second/12");
  const straight = straighten(sign.mapCorners, size);
  const bottom = { a: { x: 0, y: straight.depth }, b: { x: 100, y: straight.depth } };
  const picture = { straight, light: null!, walls: [bottom], halfWidth: 1.5, outline: null };
  const { exits, walls } = buildFloor(sign, size, picture);
  const exit = exits.find(({ id }) => id === "E1")!;
  expect(exit.at.y).toBeCloseTo(straight.depth);
  expect(isOpen(walls, { at: exit.at, angle: exit.angle + Math.PI / 2 })).toBe(true);
});

test("a reading without hallways doesn't break anything", () => {
  const { sign, size } = reading("second/01");
  const floor = buildFloor({ ...sign, edges: [] }, size, null);
  expect(floor).toMatchObject({ hallways: [], walls: [] });
  expect(floor.doors).toHaveLength(26);
  expect(floor.start).toEqual(floor.seen.start);
});

test.each(["second/02", "sample/apartments"])("%s: a wall stands between the way out and the way back", (name) => {
  const { floor } = floorOf(name);
  const lane = (from: string, to: string) => floor.hallways.find((h) => (h.from === from && h.to === to) || (h.from === to && h.to === from))!;
  const back = lane("C1", "E1");
  const out = lane("J4", "J3");
  for (const share of [0.1, 0.3, 0.5, 0.7, 0.9]) {
    const p = { x: back.a.x + (back.b.x - back.a.x) * share, y: back.a.y };
    const q = { x: p.x, y: out.a.y };
    expect(distance(p, q)).toBeGreaterThan(2);
    expect(isClear(floor.walls, { a: p, b: q }, 0.01)).toBe(false);
  }
});

describe("printed walls", () => {
  const total = (walls: Wall[]) => walls.reduce((sum, wall) => sum + length(wall), 0);

  test.each(samples())("$name: almost all of them stay", ({ floor, picture }) => {
    // Gone are only the openings for doors and exits, and what really stands in the way.
    const openings = [...floor.doors, ...floor.exits].reduce((sum, { width }) => sum + width, 0);
    expect(total(picture!.walls!) - total(floor.walls)).toBeLessThan(openings + 0.01 * total(picture!.walls!));
  });

  // Gemini saw some of them up to 6 units away, and door 336 past the end of the hallway.
  test("every door of the hotel stands in its own gap, whichever reading it comes from", async () => {
    const { pixels, photo } = await sample("hotel");
    const other = crop(reading("first/01").sign, "hotel", 900);
    for (const { sign, size, picture } of [floorOf("sample/hotel"), { sign: other, size: photo, picture: readPhoto(pixels, photo, other) }]) {
      const floor = buildFloor(sign, size, picture);
      expect(floor.doors).toHaveLength(26);
      const wrong = floor.doors.flatMap(({ at }, i) => {
        const label = sign.doors[i].label!;
        return distance(at, inHotel(HOTEL_DOORS[label], floor, size)) > 1.2 ? [label] : [];
      });
      expect(wrong).toEqual([]);
    }
  });

  test.each(samples())("$name: the building holds every hallway, and reaches past every exit", ({ floor }) => {
    const isInside = (p: XY) => floor.outline.reduce((inside, a, i) => {
      const b = floor.outline[(i + 1) % floor.outline.length];
      return a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x ? !inside : inside;
    }, false);
    for (const { a, b } of floor.hallways) for (const end of [a, b]) expect(isInside(end)).toBe(true);
    for (const { at } of floor.exits) expect(isInside(at)).toBe(true);
  });
});
