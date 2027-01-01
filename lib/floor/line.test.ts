import { describe, expect, test } from "vitest";
import { findBackup } from "../sign/backup";
import { reading } from "../sign/fixtures/readings";
import { findRoute, type Route } from "../sign/route";
import { barrierHeight, placeBlockage } from "./blockage";
import { buildFloor } from "./build";
import { distance } from "./geometry";
import { alongLine, drawLine } from "./line";
import { move } from "./straighten";
import { gapBetween, INPUTS, isClear, signWith, SIZE } from "./testing";
import type { Floor, Line } from "./types";
import { reachedAt, spreadWave } from "./wave";

const all = INPUTS.map(({ name, sign, size, picture }) => {
  const floor = buildFloor(sign, size, picture);
  const a = findRoute(sign, size);
  const b = a && findBackup(sign, size, a);
  const stepFree = findRoute(sign, size, { noStairs: true });
  return { name, sign, size, floor, a, b, stepFree };
});
const withRoute = all.filter((one) => one.a !== null);
const find = (name: string) => all.find((one) => one.name.startsWith(name))!;
const lineTo = (floor: Floor, route: Route | null) => (route ? drawLine(route, floor) : null);

function draw(points: Record<string, [number, number]>, hallways: string, options: Parameters<typeof signWith>[2]) {
  const sign = signWith(points, hallways, options);
  const floor = buildFloor(sign, SIZE, null);
  return { floor, line: drawLine(findRoute(sign, SIZE)!, floor)! };
}

describe("drawLine", () => {
  test("goes straight to the exit", () => {
    const { line } = draw({ A: [100, 400], B: [800, 400] }, "A-B", { exits: ["B"], you: [300, 400] });
    expect(line.points[0]).toEqual({ x: 30, y: 25 });
    expect(line.points.at(-1)!.x).toBeCloseTo(80);
    expect(line.length).toBeCloseTo(50);
    expect(line.room).toBe(0);
  });

  test("rounds a corner, but counts the way along the middle", () => {
    const { line } = draw({ A: [100, 160], B: [500, 160], C: [500, 800] }, "A-B B-C", { exits: ["C"], you: [200, 160] });
    expect(line.length).toBeCloseTo(30 + 40);
    expect(line.points.some((p) => distance(p, { x: 50, y: 10 }) < 0.2)).toBe(false);
    expect(line.points.length).toBeGreaterThan(6);
    for (const { x, y } of line.points) expect(x <= 50.001 && y >= 9.999).toBe(true);
    // A step ends at the corner, not where the rounding begins.
    expect(line.stretches[0][1]).toBeCloseTo(30);
  });

  test("is nothing if you are already there", () => {
    const { floor, a } = find("first/15");
    expect(drawLine(a!, floor)).toBeNull();
  });

  const lines = withRoute.flatMap(({ name, floor, a, b, stepFree }) =>
    (["a", "b", "stepFree"] as const).flatMap((which) => {
      const route = { a, b, stepFree }[which];
      const line = lineTo(floor, route);
      return route && line ? [{ name, which, floor, route, line }] : [];
    }),
  );

  test.each(lines)("$name $which: from you to the exit, and never through a wall", ({ floor, route, line }) => {
    expect(line.points[0]).toEqual(floor.start);
    const exit = floor.exits.find(({ id }) => id === route.destination.id)!;
    expect(distance(line.points.at(-1)!, exit.place)).toBeLessThan(0.01);
    line.points.slice(1).forEach((b, i) => {
      const a = line.points[i];
      if (distance(a, b) > 0.01) expect(isClear(floor.walls, { a, b }, 0.3)).toBe(true);
    });
  });

  const toStairs = lines.filter(({ name, which }) => /sample\/(hotel|apartments)/.test(name) && which !== "stepFree");
  test.each(toStairs)("$name $which: through the middle of the door, and on to the stairs behind it", ({ floor, route, line }) => {
    const exit = floor.exits.find(({ id }) => id === route.destination.id)!;
    const { at, angle } = alongLine(line, line.door);
    expect(distance(at, exit.at)).toBeLessThan(0.35);
    expect(Math.cos(angle - exit.angle)).toBeGreaterThan(0.95); // The line may still be coming around a corner.
    expect(line.length - line.door).toBeGreaterThan(1.5);
  });

  test("apartments: the way to Stair 2 turns like the one that is printed on the sign", () => {
    const { floor, a } = find("sample/apartments");
    const { points } = lineTo(floor, a)!;
    // Up through the door, and then left to the stairs. Measured on the photo.
    const printed = [{ x: 475, y: 284 }, { x: 474, y: 266 }, { x: 460, y: 265 }].map((p) => move(floor.straight.toFloor, p));
    for (const p of printed) expect(gapBetween([p], points)).toBeLessThan(0.7);
  });

  test.each(lines)("$name $which: knows how far the door is", ({ floor, route, line }) => {
    const { at, place } = floor.exits.find(({ id }) => id === route.destination.id)!;
    expect(distance(alongLine(line, line.door).at, at)).toBeLessThan(0.5);
    if (distance(at, place) < 0.01) expect(line.door).toBe(line.length);
  });

  // In a room near a corner, the closest hallway isn't always where the route begins.
  test.each([["sample/apartments", [475, 445]], ["first/05", [795, 244]], ["first/03", [113, 430]]] as [string, [number, number]][])(
    "%s, in a room at %s: never through a wall either",
    (name, youAreHere) => {
      const { sign: read, size, picture } = INPUTS.find((one) => one.name.startsWith(name))!;
      const sign = { ...read, youAreHere, insideRoom: true };
      const floor = buildFloor(sign, size, picture);
      const { points } = drawLine(findRoute(sign, size)!, floor)!;
      expect(points[0]).toEqual(floor.start);
      for (const [i, b] of points.slice(1).entries()) expect(isClear(floor.walls, { a: points[i], b }, 0.3)).toBe(true);
    },
  );

  test.each(lines)("$name $which: the distances and steps fit together", ({ route, line }) => {
    expect(line.seen).toHaveLength(line.points.length);
    expect(line.walked).toHaveLength(line.points.length);
    expect(line.walked[0]).toBe(0);
    expect(line.walked.at(-1)).toBeCloseTo(line.length);
    line.walked.slice(1).forEach((value, i) => expect(value).toBeGreaterThanOrEqual(line.walked[i] - 1e-9));

    expect(line.stretches).toHaveLength(route.steps.length);
    expect(line.stretches[0][0]).toBe(0);
    line.stretches.slice(1).forEach(([from], i) => expect(from).toBeCloseTo(line.stretches[i][1]));
    expect(line.stretches.at(-1)![1]).toBeCloseTo(line.length);
  });

  test("the way out of a room is a part of its own", () => {
    for (const { floor, route, line } of lines) {
      expect(line.room).toBeCloseTo(route.offHallway ? distance(floor.start!, floor.entry!) : 0);
    }
    expect(lines.filter(({ line }) => line.room > 0).map(({ name }) => name)).toContain("first/04-dublin-hotel");
  });

  test("starts at the printed dot while the photo is still flat", () => {
    for (const { floor, line } of lines) expect(line.seen[0]).toEqual(floor.seen.start);
  });

  test("apartments: the way there and the way back stay apart", () => {
    for (const name of ["first/02", "second/02"]) {
      const { floor, b } = find(name);
      const { points, walked, stretches } = lineTo(floor, b)!;
      const turn = stretches[b!.steps.findIndex(({ turn }) => turn === "around")][0];
      const before = points.filter((_, i) => walked[i] < turn - 3);
      const after = points.filter((_, i) => walked[i] > turn + 5);
      expect(gapBetween(before, after)).toBeGreaterThan(2.2);
    }
  });
});

describe("spreadWave", () => {
  /** How long until the wave gets to the first way out. It passes elevators too, but they aren't one. */
  const firstWayOut = (floor: Floor, a: Route) => {
    const isWayOut = (id: string) => id === a.destination.id || floor.exits.some((exit) => exit.id === id && exit.kind === "exit");
    return Math.min(...Object.entries(spreadWave(floor)!.exits).filter(([id]) => isWayOut(id)).map(([, at]) => at));
  };

  test.each(withRoute.filter(({ name }) => !name.startsWith("made-up")))("$name: gets to Exit A first, just when its line ends", ({ name, floor, a }) => {
    const atA = spreadWave(floor)!.exits[a!.destination.id];
    // Both ways out of second/01 are equally long in the photo. Without its printed walls, that's a tie here too.
    expect(atA - firstWayOut(floor, a!)).toBeLessThan(name.startsWith("second/01") ? 1 : 0.001);
    const line = lineTo(floor, a);
    if (line) expect(atA).toBeCloseTo(line.length);
  });

  test("gets to the nearer exit first, even if the sign's own route leads past it", () => {
    const { floor, a } = find("made-up/pastNearerExit");
    expect(firstWayOut(floor, a!)).toBeLessThan(spreadWave(floor)!.exits[a!.destination.id] - 5);
  });

  test("never gets to hallways that hang on nothing", () => {
    const { floor } = find("first/10");
    const { hallways, reach, exits, lost } = spreadWave(floor)!;
    const loose = floor.hallways.filter(({ from, to }) => ["H4", "S3", "H5", "S4"].includes(from) || ["H4", "S3", "H5", "S4"].includes(to));
    expect(loose).toHaveLength(2);
    for (const { a } of loose) expect(hallways.some((piece) => distance(piece.a, a) < 0.01 || distance(piece.b, a) < 0.01)).toBe(false);
    expect(Number.isFinite(reach)).toBe(true);
    expect([...Object.keys(exits), ...lost].sort()).toEqual(floor.exits.map(({ id }) => id).sort());
    expect(lost.length).toBeGreaterThan(0);
    expect(spreadWave(find("sample/hotel").floor)!.lost).toEqual([]);
  });

  test.each(withRoute)("$name: runs at one speed, and meets itself in a loop", ({ floor }) => {
    const { hallways, reach } = spreadWave(floor)!;
    for (const { a, b, atA, atB } of hallways) expect(atB - atA).toBeCloseTo(distance(a, b));
    expect(Math.max(...hallways.map(({ atB }) => atB))).toBeLessThanOrEqual(reach + 1e-9);
  });

  test("apartments: goes through the door and around the corner to the stairs, like the line", () => {
    const { floor, a } = find("sample/apartments");
    const { hallways } = spreadWave(floor)!;
    const { points, walked } = lineTo(floor, a)!;
    for (const along of [25, 45, 70, 90].map((share) => (share / 100) * walked.at(-1)!)) {
      const { at } = alongLine({ points, walked }, along);
      const near = hallways.flatMap(({ a: from, b: to, atA }) => (gapBetween([at], [from, to]) < 0.7 ? [atA + distance(from, at)] : []));
      expect(Math.min(...near.map((when) => Math.abs(when - along)))).toBeLessThan(1);
    }
  });

  test("passes the doors on the way one after another", () => {
    const { sign, size, picture } = INPUTS.find(({ name }) => name === "sample/hotel")!;
    const floor = buildFloor(sign, size, picture);
    const wave = spreadWave(floor)!;
    const at = (label: string) => reachedAt(wave, floor.doors[sign.doors.findIndex((door) => door.label === label)].at)!;
    // Left of you, then right of you and around the corner.
    for (const passed of [["316", "312", "306", "302"], ["320", "326", "332", "336"]]) {
      const times = passed.map(at);
      expect(times).toEqual([...times].sort((p, q) => p - q));
      expect(times[0]).toBeGreaterThan(0);
      expect(times.at(-1)).toBeLessThan(wave.reach);
    }
  });

  test("never gets to a door on a hallway that hangs on nothing", () => {
    const wave = { reach: 10, exits: {}, lost: [], hallways: [{ a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, atA: 0, atB: 10 }] };
    expect(reachedAt(wave, { x: 4, y: 1 })).toBeCloseTo(4);
    expect(reachedAt(wave, { x: 40, y: 30 })).toBeNull();
  });

  test("is nothing without a dot", () => {
    expect(spreadWave(find("first/03").floor)).toBeNull();
  });
});

describe("placeBlockage", () => {
  const onLine = ({ points, walked }: Line, along: number) => {
    const i = Math.max(1, walked.findIndex((value) => value >= along));
    const share = walked[i] === walked[i - 1] ? 0 : (along - walked[i - 1]) / (walked[i] - walked[i - 1]);
    return { x: points[i - 1].x + (points[i].x - points[i - 1].x) * share, y: points[i - 1].y + (points[i].y - points[i - 1].y) * share };
  };

  test.each(withRoute)("$name: on the way to A, with room to you and to B", ({ name, floor, a, b }) => {
    const blockage = placeBlockage(a!, b, floor);
    const line = lineTo(floor, a);
    // Here the exit comes right after a corner, or you already stand next to it.
    if (["first/08-german-clinic", "first/14-trick-one-exit", "first/15-trick-steep-angle"].includes(name)) {
      expect(blockage).toMatchObject({ onExit: true, at: floor.exits.find(({ id }) => id === a!.destination.id)!.at });
      return;
    }
    expect(blockage.onExit).toBe(false);
    expect(distance(onLine(line!, blockage.along), blockage.at)).toBeLessThan(0.05);
    expect(distance(blockage.at, floor.start!)).toBeGreaterThanOrEqual(3);
    expect(blockage.along).toBeGreaterThan(line!.room);
    expect(blockage.along).toBeLessThan(line!.door - 2);
    if (b) expect(gapBetween([blockage.at], lineTo(floor, b)!.points)).toBeGreaterThanOrEqual(3);
  });

  test.each(withRoute)("$name: stands straight across, not on a corner", ({ floor, a, b }) => {
    const { at, angle, along, onExit } = placeBlockage(a!, b, floor);
    if (onExit) return;
    const line = lineTo(floor, a)!;
    const pieceOf = (distanceWalked: number) => alongLine(line, distanceWalked).angle;
    expect(pieceOf(along - 1)).toBeCloseTo(angle);
    expect(pieceOf(along + 1)).toBeCloseTo(angle);
    expect(distance(at, line.points.at(-1)!)).toBeGreaterThan(2);
  });

  test.each(withRoute)("$name: the barrier is easy to see, but never stands in another way", ({ floor, a, b }) => {
    const { at, angle, wide } = placeBlockage(a!, b, floor);
    expect(wide).toBeGreaterThanOrEqual(2 * floor.halfWidth);
    const along = Array.from({ length: 21 }, (_, i) => (i / 20 - 0.5) * wide).map((right) => ({ x: at.x - Math.sin(angle) * right, y: at.y + Math.cos(angle) * right }));
    if (b) expect(gapBetween(along, lineTo(floor, b)!.points)).toBeGreaterThan(0.9); // That line is up to 1.3 wide.
    for (const { a: from, b: to } of floor.hallways) {
      if (gapBetween([at], [from, to]) > floor.halfWidth && wide > 2 * floor.halfWidth) expect(gapBetween(along, [from, to])).toBeGreaterThan(floor.halfWidth);
    }
  });

  test("in the samples it's wider than the narrow hallways it stands in", () => {
    const wide = (name: string) => { const { floor, a, b } = find(name); return placeBlockage(a!, b, floor).wide; };
    expect(wide("sample/hotel")).toBe(5);
    expect(wide("sample/apartments")).toBe(5);
    expect(wide("sample/office")).toBeGreaterThan(3.5);
  });

  test("it's higher than the walls, and in a narrow hallway with its low walls even more", () => {
    expect(barrierHeight({ wide: 5 }, 2.4)).toBeCloseTo(3);
    expect(barrierHeight({ wide: 5 }, 0.9)).toBeCloseTo(2);
  });

  test("stands across the hallway, where the two ways have parted", () => {
    const { floor, a, b } = find("first/05");
    const { at, along } = placeBlockage(a!, b, floor);
    expect(along).toBeGreaterThan(40);
    expect(isClear(floor.walls, { a: at, b: { x: at.x + 0.1, y: at.y } }, 0.3)).toBe(true);
  });
});

test("the samples keep the distances measured before", () => {
  const lengths = ["second/01", "second/02", "second/12"].map((name) => {
    const { floor, a, b } = find(name);
    return [lineTo(floor, a)!.length, lineTo(floor, b)!.length].map(Math.round);
  });
  // Measured in the research: 59/61, 21/53, 21/31. The exits now sit in the wall, so some end a little earlier.
  for (const [i, [a, b]] of [[59, 61], [21, 53], [21, 31]].entries()) {
    expect(Math.abs(lengths[i][0] - a)).toBeLessThanOrEqual(4);
    expect(Math.abs(lengths[i][1] - b)).toBeLessThanOrEqual(4);
  }
  expect(reading("second/01").name).toBe("second/01-japan-hotel");
});
