import { describe, expect, test } from "vitest";
import { heightsOf } from "../floor/building";
import { distance } from "../floor/geometry";
import { alongLine } from "../floor/line";
import { SAMPLE_INPUTS } from "../floor/testing";
import { createWalk, fromHere, type Here } from "./walk";
import { planOf } from "./ways";

const plans = SAMPLE_INPUTS.map((input) => ({ name: input.name, plan: planOf(input) }));
const [{ plan: hotel }] = plans;
const half = hotel.floor.halfWidth;
const { normal, blocked } = hotel.ways;
const [A, B] = [normal.way!, blocked.way!];
const eye = heightsOf(half).eye;
const make = (still = false) => createWalk({ half, eye, still });

type Walk = ReturnType<typeof createWalk>;
function pass(walk: Walk, ms: number, each: (frame: ReturnType<Walk["next"]>) => void = () => {}) {
  let frame = walk.next(0);
  for (let t = 0; t < ms; t += 16) each((frame = walk.next(16)));
  return frame;
}

describe("turning back", () => {
  test("with the way blocked ahead, you go back to where you started, and on from there", () => {
    const rest = fromHere(blocked, { line: A, at: 16 }, half);
    expect(rest.lead).toEqual({ line: A, from: 16, to: expect.closeTo(0, 0) });
    expect(rest.way).toBe(B);
    expect(rest.join).toBeLessThan(1);
  });

  test("and the other way around, once it's open again", () => {
    const rest = fromHere(normal, { line: B, at: 20 }, half);
    expect(rest).toMatchObject({ way: A, lead: { line: B, from: 20 }, blockage: null });
  });

  test("someone who is still on their way back just turns around again", () => {
    expect(fromHere(normal, { line: A, at: 9 }, half)).toMatchObject({ way: A, join: 9, lead: undefined });
  });

  test.each(plans)("$name: what blocks the way is ahead of you, never behind, and never on the new way", ({ plan }) => {
    const h = plan.floor.halfWidth;
    const line = plan.ways.normal.way!;
    for (let at = 0; at < line.door - 2 * h; at += 1) {
      const { blockage, way, lead, join = 0 } = fromHere(plan.ways.blocked, { line, at }, h);
      expect(blockage!.along).toBeGreaterThan(at + h);
      expect(blockage!.along).toBeLessThanOrEqual(line.door + 1e-6);
      if (lead) expect(lead.from).toBe(at);
      for (let s = join; way && s < way.length; s += 0.5) expect(distance(alongLine(way, s).at, blockage!.at)).toBeGreaterThan(0.5 * h);
    }
  });

  test("no other way out: nothing to walk to, and it's still blocked ahead", () => {
    const rest = fromHere({ ...blocked, way: null, exit: null }, { line: A, at: 10 }, half);
    expect(rest.lead).toBeUndefined();
    expect(rest.blockage!.along).toBeGreaterThan(10);
  });
});

describe("the walk", () => {
  test("comes down to where you are, looks along the way, and walks to the exit by itself", () => {
    const walk = make();
    walk.start(normal);
    expect(walk.next(0).share).toBe(0);
    const down = pass(walk, 3000);
    expect(down.share).toBe(1);
    expect(down.step).toBe(0);
    const end = pass(walk, 15_000);
    expect(end.isMoving).toBe(false);
    expect(end.step).toBe(A.stretches.length - 1);
    const left = distance(end.stand.at, alongLine(A, A.door).at);
    expect(left).toBeGreaterThan(half);
    expect(left).toBeLessThan(5 * half);
  });

  test("nothing jumps: not the place, not the view, also where it turns around", () => {
    const walk = make();
    walk.start(blocked);
    let last = walk.next(0);
    const smooth = (frame: typeof last) => {
      expect(distance(frame.stand.at, last.stand.at)).toBeLessThan(0.5);
      expect(Math.abs(Math.atan2(Math.sin(frame.stand.angle - last.stand.angle), Math.cos(frame.stand.angle - last.stand.angle)))).toBeLessThan(0.07);
      last = frame;
    };
    pass(walk, 7000, smooth);
    walk.turn(fromHere(normal, walk.here()!, half), 1100);
    pass(walk, 20_000, smooth);
    expect(last.isMoving).toBe(false);
    expect(distance(last.stand.at, alongLine(A, A.door).at)).toBeLessThan(5 * half);
  });

  test("when it's blocked, you stop, turn around in the dark, and go back", () => {
    const walk = make();
    walk.start(normal);
    pass(walk, 5000);
    const here = walk.here() as Here;
    walk.turn(fromHere(blocked, here, half), 1100);
    const waiting = pass(walk, 1000);
    expect(Math.abs(Math.cos(waiting.stand.angle) + 1)).toBeLessThan(0.05); // Still looks left, at the red light.
    const turned = pass(walk, 3500);
    expect(turned).toMatchObject({ isBack: true, step: null });
    expect(Math.cos(turned.stand.angle)).toBeGreaterThan(0.95);
    const later = pass(walk, 12_000);
    expect(later.isBack).toBe(false);
    expect(later.step).toBeGreaterThan(0);
  });

  test("says when a turn is made and it goes straight on", () => {
    const walk = make();
    walk.start(blocked);
    const seen: string[] = [];
    for (let i = 0; i < 1600; i++) {
      const { step, isAlong } = walk.next(16);
      const now = `${step} ${isAlong}`;
      if (seen[seen.length - 1] !== now) seen.push(now);
    }
    expect(seen).toEqual(["0 false", "0 true", "1 false", "1 true", "2 false", "3 false"]);
  });

  test("without movement, the steps lead on from the way back too", () => {
    const walk = createWalk({ half, eye: 2.9, still: true });
    walk.start(normal);
    walk.goTo(1);
    walk.next(16);
    walk.turn(fromHere(blocked, walk.here()!, half), 1100);
    expect(walk.next(16)).toMatchObject({ isBack: true });
    const seen = [0, 1, 2, 3].map((step) => {
      walk.goTo(step);
      return walk.next(16);
    });
    expect(seen.map(({ step, isBack }) => [step, isBack])).toEqual([[0, false], [1, false], [2, false], [3, false]]);
  });

  test("a push or a step takes over, and then it waits", () => {
    const walk = make();
    walk.start(normal);
    pass(walk, 3000);
    walk.push(6);
    const there = pass(walk, 4000);
    expect(there.isMoving).toBe(false);
    const at = walk.here()!.at;
    pass(walk, 3000);
    expect(walk.here()!.at).toBe(at);
    walk.goTo(1);
    expect(pass(walk, 6000).step).toBe(1);
    walk.push(-500);
    pass(walk, 9000);
    expect(walk.here()!.at).toBeCloseTo(0, 0);
  });

  test("a held key walks until it's let go", () => {
    const walk = make();
    walk.start(blocked);
    pass(walk, 3000);
    walk.hold(1);
    pass(walk, 1500);
    walk.hold(0);
    const at = walk.here()!.at;
    expect(at).toBeGreaterThan(8);
    pass(walk, 2000);
    expect(walk.here()!.at - at).toBeLessThan(4);
  });

  test("one press takes you back up, also on the way down", () => {
    const walk = make();
    walk.start(normal);
    pass(walk, 1000);
    walk.leave();
    expect(pass(walk, 3000)).toMatchObject({ share: 0, isMoving: false });
  });

  test("without movement: no flight and no walking by itself, and every step is a still view", () => {
    const walk = make(true);
    walk.start(blocked);
    expect(walk.next(16)).toMatchObject({ share: 1, isMoving: false, step: 0 });
    walk.goTo(1);
    const first = walk.next(16);
    expect(first).toMatchObject({ isMoving: false, step: 1 });
    expect(pass(walk, 2000).stand).toEqual(first.stand);
    walk.turn(fromHere(normal, walk.here()!, half), 1100);
    expect(walk.next(16)).toMatchObject({ isBack: true, isMoving: false });
    walk.leave();
    expect(walk.next(16).share).toBe(0);
  });

  test.each(plans)("$name: both ways can be walked to their end", ({ plan }) => {
    for (const rest of [plan.ways.normal, plan.ways.blocked]) {
      const walk = createWalk({ half: plan.floor.halfWidth, eye: heightsOf(plan.floor.halfWidth).eye, still: false });
      walk.start(rest);
      const end = pass(walk, 60_000);
      expect(end.isMoving).toBe(false);
      expect(end.step).toBe(rest.way!.stretches.length - 1);
    }
  });
});
