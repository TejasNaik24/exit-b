import { describe, expect, test } from "vitest";
import { findBackup } from "../sign/backup";
import { reading } from "../sign/fixtures/readings";
import { findRoute } from "../sign/route";
import { placeBlockage } from "../floor/blockage";
import { buildFloor } from "../floor/build";
import { drawLine } from "../floor/line";
import { spreadWave } from "../floor/wave";
import { buildAt, BUILD_MS, foldAt, SHOT_MS, type Shot } from "./build";
import { atRest, settleAt, settleMs, wordsChangeMs, type Rest } from "./flip";
import type { Moment } from "./moment";

const { sign, size } = reading("second/01");
const floor = buildFloor(sign, size, null);
const [routeA] = [findRoute(sign, size)!];
const routeB = findBackup(sign, size, routeA)!;
const [lineA, lineB] = [drawLine(routeA, floor)!, drawLine(routeB, floor)!];
const blockage = placeBlockage(routeA, routeB, floor);
const [exitA, exitB] = [routeA.destination.id, routeB.destination.id];

const shot: Shot = { wave: spreadWave(floor), way: lineA, exit: exitA, unusable: [] };
const normal: Rest = { way: lineA, exit: exitA, blockage: null, closed: null, unusable: [] };
const blocked: Rest = { way: lineB, exit: exitB, blockage, closed: exitA, unusable: [] };
const noWay: Rest = { way: null, exit: null, blockage: null, closed: null, unusable: [exitA, exitB] };

/** All numbers of a moment by name, so two can be compared. */
function numbers(moment: Moment): Record<string, number> {
  const name = (way: Moment["ways"][number]) => (way.line === lineA ? "A" : "B");
  const { drawn, you, lift, straight, tilt, walls, wave, glow } = moment;
  return {
    drawn, you, lift, straight, tilt, walls, wave, glow,
    ...Object.fromEntries(moment.ways.map((way) => [`way ${name(way)}`, way.to])),
    ...Object.fromEntries(moment.blockages.map(({ amount }, i) => [`blockage ${i}`, amount])),
    ...Object.fromEntries(Object.entries(moment.closed).map(([id, value]) => [`closed ${id}`, value])),
    ...Object.fromEntries(Object.entries(moment.light).map(([id, value]) => [`light ${id}`, value])),
    ...Object.fromEntries(Object.entries(moment.unusable).map(([id, value]) => [`unusable ${id}`, value])),
  };
}

function biggestStep(p: Moment, q: Moment) {
  const [a, b] = [numbers(p), numbers(q)];
  const names = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((name) => name !== "wave");
  return Math.max(...names.map((name) => Math.abs((a[name] ?? 0) - (b[name] ?? 0))));
}

describe("buildAt", () => {
  const at = (ms: number) => buildAt(ms, shot);

  test("starts as the photo and ends as the finished floor", () => {
    expect(at(0)).toMatchObject({ drawn: 1, lift: 0, straight: 0, tilt: 0, walls: 0, wave: 0, ways: [], blockages: [] });
    expect(at(SHOT_MS)).toEqual(atRest(normal));
    expect(at(Infinity)).toEqual(at(SHOT_MS));
    expect(at(-50)).toEqual(at(0));
  });

  test("the map lifts, straightens, tips back, then the walls rise", () => {
    const half = (key: "lift" | "straight" | "tilt" | "walls") => {
      let ms = 0;
      while (at(ms)[key] < 0.5) ms += 10;
      return ms;
    };
    const order = [half("lift"), half("straight"), half("tilt"), half("walls")];
    expect(order).toEqual([...order].sort((p, q) => p - q));
    expect(at(BUILD_MS)).toMatchObject({ lift: 1, straight: 1, tilt: 1, walls: 1, wave: 0 });
  });

  test("you always see where you are", () => {
    for (let ms = 0; ms <= SHOT_MS; ms += 100) expect(at(ms).you).toBe(1);
  });

  test("nothing jumps", () => {
    for (let ms = 0; ms < SHOT_MS; ms++) expect(biggestStep(at(ms), at(ms + 1))).toBeLessThan(0.01);
  });

  test("the line starts only once the wave has reached Exit A", () => {
    for (let ms = 0; ms < SHOT_MS; ms += 10) {
      if (at(ms).ways.length > 0) expect(at(ms).wave).toBeGreaterThanOrEqual(shot.wave!.exits[exitA]);
    }
    expect(at(SHOT_MS).ways).toEqual([{ line: lineA, from: 0, to: 1 }]);
  });

  describe("the exits", () => {
    const wave = { reach: 40, hallways: [], exits: { near: 10, far: 40 }, lost: ["lost"] };
    const during = (ms: number, unusable: string[] = []) => buildAt(ms, { ...shot, exit: "near", wave, unusable });
    const color = (id: string, ms: number, unusable?: string[]) => 1 - (during(ms, unusable).unusable[id] ?? 0);

    test("get their color when the wave reaches them, and not before", () => {
      const seen = { near: 0, far: 0, lost: 0 };
      for (let ms = 0; ms < SHOT_MS; ms++) {
        for (const id of ["near", "far"] as const) {
          if (color(id, ms) > 0) expect(during(ms).wave).toBeGreaterThanOrEqual(wave.exits[id]);
        }
        for (const id of ["near", "far", "lost"] as const) if (color(id, ms) < 0.5) seen[id] = ms;
        expect(biggestStep(during(ms), during(ms + 1))).toBeLessThan(0.015);
      }
      expect(seen.near).toBeLessThan(seen.far);
      expect(seen.far).toBeLessThan(seen.lost); // One it can't get to has to wait until the end.
      expect(["near", "far", "lost"].map((id) => color(id, SHOT_MS))).toEqual([1, 1, 1]);
    });

    test("never get it if they're no way out for this person", () => {
      for (let ms = 0; ms <= SHOT_MS; ms += 50) expect(color("far", ms, ["far"])).toBe(0);
    });
  });

  test("works without a dot, without a way out, and if you're already there", () => {
    expect(buildAt(SHOT_MS, { wave: null, ...noWay })).toEqual(atRest(noWay));
    expect(buildAt(SHOT_MS, { ...shot, way: null })).toEqual(atRest({ ...normal, way: null }));
  });
});

describe("settleAt", () => {
  const A = atRest(normal);
  const B = atRest(blocked);

  test("the flip takes less than 2 seconds, and ends at Exit B", () => {
    expect(settleMs(A, blocked)).toBeLessThan(2000);
    expect(settleMs(A, blocked)).toBeGreaterThan(1000);
    expect(settleAt(A, blocked, settleMs(A, blocked))).toEqual(B);
    expect(settleAt(A, blocked, Infinity)).toEqual(B);
    expect(settleAt(B, normal, settleMs(B, normal))).toEqual(A);
  });

  test("in order: blocked, the line pulls back, A closes, a new line to B, the words change", () => {
    const first = (isSo: (moment: Moment) => boolean) => {
      let ms = 0;
      while (!isSo(settleAt(A, blocked, ms))) ms += 5;
      return ms;
    };
    const way = (moment: Moment, line: typeof lineA) => moment.ways.find((one) => one.line === line)?.to ?? 0;
    const order = [
      first(({ blockages }) => blockages.some(({ amount }) => amount > 0.5)),
      first((moment) => way(moment, lineA) < 0.5),
      first(({ closed }) => closed[exitA] > 0.5),
      first((moment) => way(moment, lineB) > 0.1),
      wordsChangeMs(A, blocked),
    ];
    expect(order).toEqual([...order].sort((p, q) => p - q));
    expect(new Set(order).size).toBe(order.length);
  });

  test("the light of the old exit goes out with its door. Only then the next one comes on, with its line", () => {
    for (const [from, to, old, next, line] of [[A, blocked, exitA, exitB, lineB], [B, normal, exitB, exitA, lineA]] as const) {
      let darkest = 1;
      for (let ms = 0; ms < 2000; ms += 5) {
        const { light, closed, ways } = settleAt(from, to, ms);
        const [going, coming] = [light[old] ?? 0, light[next] ?? 0];
        expect(Math.min(going, coming)).toBe(0);
        if (to === blocked) expect(going).toBeCloseTo(1 - (closed[exitA] ?? 0));
        if (coming > 0) expect(ways.some((way) => way.line === line)).toBe(true);
        darkest = Math.min(darkest, going + coming);
      }
      expect(darkest).toBeLessThan(0.001);
    }
  });

  test("starts from exactly what's on the screen, and nothing jumps", () => {
    for (const [from, to] of [[A, blocked], [B, normal], [A, noWay], [atRest(noWay), normal]] as const) {
      expect(biggestStep(settleAt(from, to, 0), from)).toBe(0);
      for (let ms = 0; ms < settleMs(from, to); ms++) {
        expect(biggestStep(settleAt(from, to, ms), settleAt(from, to, ms + 1))).toBeLessThan(0.02);
      }
    }
  });

  test("the last press wins, no matter when", () => {
    const rests = [normal, blocked, noWay];
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let round = 0; round < 300; round++) {
      let now = A;
      let last: Rest = normal;
      for (let press = 0; press < 5; press++) {
        last = rests[Math.floor(random() * rests.length)];
        const ms = random() * 900;
        const before = now;
        expect(biggestStep(settleAt(before, last, 0), before)).toBe(0);
        now = settleAt(before, last, ms);
      }
      expect(settleMs(now, last)).toBeLessThan(2000);
      expect(settleAt(now, last, settleMs(now, last))).toEqual(atRest(last));
    }
  });

  test("an old line is gone before a new one starts", () => {
    for (const [from, to] of [[A, blocked], [B, normal]] as const) {
      for (let ms = 0; ms < 2000; ms += 5) expect(settleAt(from, to, ms).ways.length).toBeLessThanOrEqual(1);
    }
  });

  test("pressed again while the line pulls back, it just comes back out", () => {
    const half = settleAt(A, blocked, 500);
    expect(half.ways[0].line).toBe(lineA);
    const share = half.ways[0].to;
    expect(share).toBeGreaterThan(0.1);
    expect(settleAt(half, normal, 60).ways).toEqual([{ line: lineA, from: 0, to: expect.any(Number) }]);
    expect(settleAt(half, normal, 60).ways[0].to).toBeGreaterThan(share);
  });
});

describe("foldAt", () => {
  const B = atRest(blocked);

  test("ends as the photo, with you and the way still on it", () => {
    expect(foldAt(0, B)).toEqual(B);
    expect(foldAt(1, B)).toEqual({ ...B, you: 1, lift: 0, straight: 0, tilt: 0, walls: 0, blockages: [] });
  });

  test("what blocks the way sinks with the walls, before the map bends back", () => {
    for (let share = 0; share <= 1; share += 0.01) {
      const { straight, blockages } = foldAt(share, B);
      if (straight < 1) expect(blockages).toEqual([]);
    }
  });

  test("nothing jumps, in either direction", () => {
    for (let share = 0; share < 1; share += 0.001) expect(biggestStep(foldAt(share, B), foldAt(share + 0.001, B))).toBeLessThan(0.02);
  });
});
