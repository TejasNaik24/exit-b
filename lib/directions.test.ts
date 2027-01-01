import { describe, expect, test } from "vitest";
import { directionsOf } from "./directions";
import { INPUTS, SAMPLE_INPUTS } from "./floor/testing";
import { planOf } from "./motion/ways";
import { SAMPLES } from "./samples";
import { SAMPLE_ANSWERS } from "./samples.server";

const FLAGS = [false, true];
const [hotel, , office] = SAMPLE_INPUTS.map(planOf);

describe("what stands next to the floor", () => {
  test("has every step in big and small words, with the doors you pass", () => {
    const { letter, lead, steps } = directionsOf(hotel, { isBlocked: false, noStairs: false })!;
    expect([letter, lead]).toEqual(["A", "This way to Exit A."]);
    expect(steps.map(({ turn, big, more }) => [turn, big, more])).toEqual([
      ["left", "Go left", "Pass 6 doors on your left and 8 doors on your right."],
      ["arrive", "You’re at the exit", "Take the stairs."],
    ]);
    const on = (side: string) => steps[0].doors.filter((door) => door.side === side).map(({ label }) => label);
    expect(on("left")).toEqual(["311", "309", "307", "305", "303", "301"]);
    expect(on("right")).toEqual(["316", "314", "312", "310", "308", "306", "304", "302"]);
  });

  test("says after which room to turn, if the map has numbers for its rooms", () => {
    const where = (plan: typeof hotel, isBlocked: boolean) => directionsOf(plan, { isBlocked, noStairs: false })!.steps.map(({ big, after }) => [big, after]);
    expect(where(hotel, true)).toEqual([["Go right", null], ["Turn right", "after 320"], ["Turn right", "after 335"], ["You’re at the exit", null]]);
    expect(where(hotel, false)).toEqual([["Go left", null], ["You’re at the exit", null]]);
    for (const isBlocked of FLAGS) expect(where(office, isBlocked).map(([, after]) => after)).toEqual(where(office, isBlocked).map(() => null));
  });

  test("but not after a room that's far from the turn", () => {
    const dresden = planOf(INPUTS.find(({ name }) => name.startsWith("first/09"))!);
    expect(directionsOf(dresden, { isBlocked: true, noStairs: false })!.steps.map(({ big, after }) => [big, after])[1]).toEqual(["Turn right", null]);
  });

  test.each(INPUTS)("$name: that room is the last one before the turn", (input) => {
    const plan = planOf(input);
    for (const isBlocked of FLAGS) for (const noStairs of FLAGS) {
      const told = directionsOf(plan, { isBlocked, noStairs });
      const ways = noStairs ? plan.stepFree : plan.ways;
      const [route, { way }] = told?.letter === "B" ? [ways.b, ways.blocked] : [ways.a, ways.normal];
      for (const [i, { turn, after }] of (told?.steps ?? []).entries()) {
        if (after === null) continue;
        expect(turn).not.toBe("arrive");
        expect(after).toMatch(/^after (?=.*\d).{1,6}$/); // A number, and never a long name.
        const { doors } = told!.steps[i - 1];
        const length = way!.stretches[i - 1][1] - way!.stretches[i - 1][0];
        const away = ({ share }: { share: number }) => (1 - share) * length;
        const at = doors.findIndex(({ label }) => `after ${label}` === after);
        expect(away(doors[at])).toBeGreaterThan(plan.floor.halfWidth);
        expect(away(doors[at])).toBeLessThan(15);
        for (const later of doors.slice(at + 1)) expect(away(later)).toBeLessThanOrEqual(plan.floor.halfWidth); // Only doors right at the corner.
        expect(route!.steps[i - 1].hallways).toEqual({ left: 0, right: 0 }); // Or people would take that one.
      }
    }
  });

  test("is about the other way once it's blocked, and nothing where there's none", () => {
    expect(directionsOf(hotel, { isBlocked: true, noStairs: false })).toMatchObject({ letter: "B", lead: "Exit A is blocked. This way to Exit B." });
    for (const isBlocked of FLAGS) expect(directionsOf(hotel, { isBlocked, noStairs: true })).toBeNull();
    expect(directionsOf(office, { isBlocked: false, noStairs: true })).toMatchObject({ letter: "A" });
  });

  test.each(INPUTS)("$name: says what route.ts says, step by step", (input) => {
    const plan = planOf(input);
    for (const isBlocked of FLAGS) for (const noStairs of FLAGS) {
      const ways = noStairs ? plan.stepFree : plan.ways;
      const route = isBlocked && ways.a ? ways.b : ways.a;
      const told = directionsOf(plan, { isBlocked, noStairs });
      expect(told?.steps.map(({ big, more }) => `${big}.${more && ` ${more}`}`) ?? null).toEqual(route?.steps.map(({ text }) => text.replaceAll("'", "’")) ?? null);
      for (const { doors } of told?.steps ?? []) for (const { share } of doors) expect(share >= 0 && share <= 1).toBe(true);
    }
  });
});

test("the samples' answers come with the page. They're the same as on the floor, and small", () => {
  expect(Object.keys(SAMPLE_ANSWERS)).toEqual(SAMPLES.map(({ id }) => id));
  for (const [i, { id }] of SAMPLES.entries()) {
    const plan = planOf(SAMPLE_INPUTS[i]);
    expect(SAMPLE_ANSWERS[id]).toEqual({
      normal: directionsOf(plan, { isBlocked: false, noStairs: false }),
      blocked: directionsOf(plan, { isBlocked: true, noStairs: false }),
      noStairs: directionsOf(plan, { isBlocked: false, noStairs: true }),
    });
  }
  const text = JSON.stringify(SAMPLE_ANSWERS);
  expect(JSON.parse(text)).toEqual(SAMPLE_ANSWERS); // Nothing that gets lost on the way to the browser.
  expect(text.length).toBeLessThan(6000);
});
