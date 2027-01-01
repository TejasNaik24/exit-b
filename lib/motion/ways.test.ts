import { describe, expect, test } from "vitest";
import { distance } from "../floor/geometry";
import { SAMPLE_INPUTS } from "../floor/testing";
import { readPhoto } from "../photo/read";
import { sample } from "../photo/testing";
import { reading } from "../sign/fixtures/readings";
import { type Route, START_ID } from "../sign/route";
import { type Plan, planOf } from "./ways";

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
      if ((i === first && Math.abs(along) <= 0.3) || (i === last - 1 && Math.abs(along - length) <= 0.3)) atCorner[side]++;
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
    const { sign } = reading("first/01");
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

  // On sign 08, the last door leads into the stairwell. You go through it, not past it.
  test("don't count a door in the middle of the way", () => {
    const { a, b } = planOf({ ...reading("first/08"), picture: null }).ways;
    expect([a!.steps[1].doors, b!.steps[2].doors]).toEqual([null, null]);
  });
});
