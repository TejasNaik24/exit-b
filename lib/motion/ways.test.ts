import { describe, expect, test } from "vitest";
import { distance } from "../floor/geometry";
import { SAMPLE_INPUTS } from "../floor/testing";
import { readPhoto } from "../photo/read";
import { sample } from "../photo/testing";
import { crop } from "../sign/fixtures/crop";
import { reading } from "../sign/fixtures/readings";
import { type Route, START_ID } from "../sign/route";
import { type Plan, planOf, wishOf } from "./ways";

const HALF_A_DOOR = 0.7; // Floor units.

/** Compares the words with the doors beside one step on the floor itself. A door right at a corner may count or not. */
function expectSameDoors({ floor }: Plan, route: Route, step: number) {
  const places = new Map(floor.hallways.flatMap(({ from, to, a, b }) => [[from, a], [to, b]] as const));
  const [sure, atCorner] = [{ left: 0, right: 0 }, { left: 0, right: 0 }];
  const [first, last] = route.steps[step].stretch!;
  for (let i = first; i < last; i++) {
    const [from, to] = [route.nodeIds[i], route.nodeIds[i + 1]].map((id) => (id === START_ID ? floor.start! : places.get(id)!));
    const length = distance(from, to);
    const ahead = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
    for (const { at, angle } of floor.doors) {
      const [x, y] = [at.x - from.x, at.y - from.y];
      const [along, right] = [x * ahead.x + y * ahead.y, ahead.x * y - ahead.y * x];
      const isBesideHallway = Math.abs(Math.cos(angle) * ahead.y - Math.sin(angle) * ahead.x) < 0.5; // Not in the wall at its end.
      if (!isBesideHallway || Math.abs(right) >= 1.6 * floor.halfWidth) continue;
      const side = right > 0 ? "right" : "left";
      if ((i === first && Math.abs(along) <= HALF_A_DOOR) || (i === last - 1 && Math.abs(along - length) <= HALF_A_DOOR)) atCorner[side]++;
      else if (along > 0 && along <= length) sure[side]++;
    }
  }
  const { doors, text } = route.steps[step];
  for (const side of ["left", "right"] as const) {
    expect(doors![side], `${text} (${side})`).toBeGreaterThanOrEqual(sure[side]);
    expect(doors![side], `${text} (${side})`).toBeLessThanOrEqual(sure[side] + atCorner[side]);
  }
}

describe("the words and the floor", () => {
  // Another reading of the hotel's photo. It has door 318 a little behind you. Its printed gap is a little ahead.
  test("count the same doors, where the sign has them", async () => {
    const { pixels, photo } = await sample("hotel");
    const sign = crop(reading("first/01").sign, "hotel", 900);
    const plan = planOf({ sign, size: photo, picture: readPhoto(pixels, photo, sign) });
    expect(plan.ways.a!.steps[0].text).toBe("Go right. Pass 2 doors on your left.");
    expect(plan.ways.a!.steps[0].passed.map(({ door }) => sign.doors[door].label)).toEqual(["318", "320"]);
    for (const way of [plan.ways.a!, plan.ways.b!]) {
      way.steps.forEach(({ doors, turn }, i) => {
        if (doors && turn !== "arrive") expectSameDoors(plan, way, i);
      });
    }
  });

  test.each(SAMPLE_INPUTS)("$name: count the same doors", (input) => {
    const plan = planOf(input);
    for (const way of [plan.ways.a!, plan.ways.b!]) {
      way.steps.forEach(({ doors, turn }, i) => {
        if (doors && turn !== "arrive") expectSameDoors(plan, way, i);
      });
    }
  });

  // Door 336 is right at the corner. If it's unclear whether you pass it, the whole step says nothing about doors.
  test("say what someone really passes on the samples", () => {
    const words = (name: string) => {
      const { a, b } = planOf(SAMPLE_INPUTS.find((one) => one.name === `sample/${name}`)!).ways;
      return [a!, b!].map(({ steps }) => steps.map(({ text }) => text));
    };
    const stairs = "You're at the exit. Take the stairs.";
    expect(words("hotel")).toEqual([
      ["Go left. Pass 6 doors on your left and 8 doors on your right.", stairs],
      ["Go right. Pass 2 doors on your left.", "Turn right. Pass 5 doors on your left and 2 doors on your right.", "Turn right.", stairs],
    ]);
    expect(words("apartments")).toEqual([
      ["Go left.", "Turn right.", "You're at the exit, Stair 2. Take the stairs."],
      ["Go right.", "Turn around. Take the hallway next to this one.", "You're at the exit, Stair 1. Take the stairs."],
    ]);
    expect(words("office")).toEqual([["Go right.", "Turn right.", "You're at the exit."], ["Go left.", "Turn left.", "You're at the exit."]]);
  });

  // On sign 08, the last door leads into the stairwell. You go through it, not past it.
  test("don't count a door in the middle of the way", () => {
    const { a, b } = planOf({ ...reading("first/08"), picture: null }).ways;
    expect([a!.steps[1].doors, b!.steps[2].doors]).toEqual([null, null]);
  });
});

test("what the floor shows says which of the four answers it is", () => {
  const plan = planOf(SAMPLE_INPUTS[0]);
  expect(wishOf(plan, plan.ways.normal)).toEqual({ isBlocked: false, noStairs: false });
  expect(wishOf(plan, plan.ways.blocked)).toEqual({ isBlocked: true, noStairs: false });
  // The hotel has no way out without stairs. Then nothing is blocked either, whatever was pressed before.
  expect(wishOf(plan, plan.stepFree.blocked)).toEqual({ isBlocked: false, noStairs: true });
  // Someone who walks it may have a piece to go back first.
  expect(wishOf(plan, { ...plan.ways.blocked, join: 3 })).toEqual({ isBlocked: true, noStairs: false });
  expect(wishOf(plan, { ...plan.ways.normal, way: null })).toBeNull();
});
