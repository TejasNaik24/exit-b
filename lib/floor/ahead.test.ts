import { describe, expect, test } from "vitest";
import { planOf } from "../motion/ways";
import { aheadOf } from "./ahead";
import { INPUTS } from "./testing";

const planNamed = (name: string) => planOf(INPUTS.find((input) => input.name === `sample/${name}`)!);
const normal = { isBlocked: false, noStairs: false };
const hotel = planNamed("hotel");

describe("what you see down the hallway", () => {
  test("in the hotel: 6 doors on the left, 8 on the right, and the exit with its stairs", () => {
    const view = aheadOf(hotel, normal, 0)!;
    expect(view.doors.filter(({ side }) => side === "left")).toHaveLength(6);
    expect(view.doors.filter(({ side }) => side === "right")).toHaveLength(8);
    expect(view).toMatchObject({ ahead: "exit", isHere: false, hasStairs: true, blockedAt: null });
  });
  test("the other way: a corner to the right, and another one", () => {
    const blocked = { isBlocked: true, noStairs: false };
    expect([0, 1, 2, 3].map((step) => aheadOf(hotel, blocked, step)!.ahead)).toEqual(["right", "right", "exit", "exit"]);
    expect(aheadOf(hotel, blocked, 3)!.isHere).toBe(true);
  });
  test("the barrier stands there as soon as someone presses the button, and while the words are about the old way", () => {
    const { blockedAt } = aheadOf(hotel, normal, 0, true)!;
    expect(blockedAt).toBeGreaterThan(0.2);
    expect(blockedAt).toBeLessThan(0.9);
    expect(aheadOf(hotel, { isBlocked: true, noStairs: false }, 0, true)!.blockedAt).toBeNull();
  });
  test("without a way there's nothing to see", () => expect(aheadOf(hotel, { isBlocked: false, noStairs: true }, 0)).toBeNull());
  test("turning around shows a side too, if the way goes on around a corner", () => {
    const view = aheadOf(planNamed("apartments"), { isBlocked: true, noStairs: false }, 0)!;
    expect(["left", "right"]).toContain(view.ahead);
  });
});

describe.each(INPUTS)("$name", (input) => {
  const plan = planOf(input);
  test.each([[false, false], [true, false], [false, true], [true, true]])("every step has a picture that makes sense (blocked %s, no stairs %s)", (isBlocked, noStairs) => {
    const ways = noStairs ? plan.stepFree : plan.ways;
    const route = isBlocked ? ways.b : ways.a;
    route?.steps.forEach((step, i) => {
      const view = aheadOf(plan, { isBlocked, noStairs }, i, isBlocked)!;
      expect(view.length).toBeGreaterThanOrEqual(8);
      expect(view.length).toBeLessThan(400);
      expect(view.isHere).toBe(step.turn === "arrive");
      for (const { share } of view.doors) {
        expect(share).toBeGreaterThanOrEqual(0);
        expect(share).toBeLessThanOrEqual(1);
      }
      expect(view.doors).toHaveLength(step.passed.length);
    });
  });
});
