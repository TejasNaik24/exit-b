import { describe, expect, it } from "vitest";
import { planOf } from "../motion/ways";
import { passedDoors } from "./passed";
import { INPUTS, SAMPLE_INPUTS } from "./testing";

describe("the doors you pass on a step", () => {
  it("lists them in the order you walk past them, left and right", () => {
    const plan = planOf(SAMPLE_INPUTS[0]);
    const doors = passedDoors(plan, plan.ways.a!, plan.ways.normal.way, 0);
    const on = (side: string) => doors.filter((door) => door.side === side).map(({ label }) => label).join(" ");
    expect(on("left")).toBe("311 309 307 305 303 301");
    expect(on("right")).toBe("316 314 312 310 308 306 304 302");
  });
  it("is empty when the doors can't be counted, and when there's no line", () => {
    const plan = planOf(SAMPLE_INPUTS[0]);
    expect(passedDoors(plan, plan.ways.a!, plan.ways.normal.way, 1)).toEqual([]);
    expect(passedDoors(plan, plan.ways.a!, null, 0)).toEqual([]);
  });
  it.each(INPUTS.map((input) => [input.name, input] as const))("%s: as many as the words say, and all on the way", (_, input) => {
    const plan = planOf(input);
    for (const { route, line } of [{ route: plan.ways.a, line: plan.ways.normal.way }, { route: plan.ways.b, line: plan.ways.blocked.way }]) {
      if (!route || !line) continue;
      route.steps.forEach((step, i) => {
        const doors = passedDoors(plan, route, line, i);
        expect(doors.filter(({ side }) => side === "left")).toHaveLength(step.doors?.left ?? 0);
        expect(doors.filter(({ side }) => side === "right")).toHaveLength(step.doors?.right ?? 0);
        expect(doors.map(({ share }) => share)).toEqual(doors.map(({ share }) => share).sort((p, q) => p - q));
        for (const { share } of doors) expect(share >= 0 && share <= 1).toBe(true);
      });
    }
  });
});
