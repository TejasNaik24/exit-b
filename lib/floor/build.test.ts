import { describe, expect, test } from "vitest";
import { ALL, reading } from "../sign/fixtures/readings";
import { findRoute } from "../sign/route";
import type { Sign } from "../sign/schema";
import { buildFloor } from "./build";
import { boxAlong, cut, distance, fromLine } from "./geometry";
import { move, straighten, toPixels } from "./straighten";
import type { Floor, Wall, XY } from "./types";

const floors = ALL.map((one) => ({ ...one, floor: buildFloor(one.sign, one.size, null) }));
const floorOf = (name: string) => floors.find((one) => one.name.startsWith(name))!;

const length = ({ a, b }: Wall) => distance(a, b);
const isClear = (walls: Wall[], line: Wall, side: number, longer = 0) =>
  walls.every((wall) => cut(wall, boxAlong(line, side, longer)).reduce((sum, piece) => sum + length(piece), 0) > length(wall) - 1e-6);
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

/** A sign made of points [x, y] and hallways like "A-B". */
function signWith(points: Record<string, [number, number]>, edges: string[], exits: string[]): Sign {
  return {
    isEvacuationMap: true, floorLabel: null, mapCorners: null, youAreHere: null, insideRoom: null,
    nodes: Object.entries(points).map(([id, [x, y]]) => {
      return { id, point: [y, x], kind: exits.includes(id) ? "exit" : "junction", label: null, needsStairs: null };
    }),
    edges: edges.map((pair) => ({ from: pair.split("-")[0], to: pair.split("-")[1] })),
    doors: [], printedRoutes: [], unsure: [], warnings: [], dropped: { doors: 0, printedRoutes: [] },
  };
}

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
    for (const hallway of floor.hallways) expect(isClear(floor.walls, hallway, 0.3, -0.3)).toBe(true);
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
    floor.exits.forEach(({ at }, i) => expect(distance(at, floor.seen.exits[i])).toBeLessThanOrEqual(5));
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
    const sign = signWith({ A: [100, 300], J: [500, 300], B: [900, 300], E: [500, 316] }, ["A-J", "J-B", "J-E"], ["E"]);
    const { exits } = buildFloor(sign, { width: 1600, height: 1000 }, null);
    expect(exits[0].at.x).toBeCloseTo(50);
    expect(exits[0].at.y).toBeCloseTo((300 / 1000) * 62.5 + 1.5);
  });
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

test("apartments: a wall stands between the way out and the way back", () => {
  const { floor } = floorOf("second/02");
  const lane = (from: string, to: string) => floor.hallways.find((h) => (h.from === from && h.to === to) || (h.from === to && h.to === from))!;
  const back = lane("C1", "E1");
  const out = lane("J4", "J3");
  for (const share of [0.3, 0.5, 0.7]) {
    const p = { x: back.a.x + (back.b.x - back.a.x) * share, y: back.a.y };
    const q = { x: p.x, y: out.a.y };
    expect(distance(p, q)).toBeGreaterThan(2);
    expect(isClear(floor.walls, { a: p, b: q }, 0.01)).toBe(false);
  }
});
