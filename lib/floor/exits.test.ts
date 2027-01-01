import { describe, expect, test } from "vitest";
import { planOf } from "../motion/ways";
import { stairsWords } from "../words";
import { exitChoices } from "./exits";
import { INPUTS, SAMPLE_INPUTS } from "./testing";

const FLAGS = [false, true];
const [hotel, apartments, office] = SAMPLE_INPUTS.map(planOf);
const calm = { isBlocked: false, noStairs: false, isClosed: false };
const blocked = { isBlocked: true, noStairs: false, isClosed: true };

describe("exitChoices", () => {
  test("names both ways out of the samples", () => {
    const words = (plan: typeof hotel) => exitChoices(plan, calm).map(({ letter, name, needsStairs }) => [letter, name, stairsWords(needsStairs)]);
    expect(words(hotel)).toEqual([["A", null, "Stairs"], ["B", null, "Stairs"]]);
    expect(words(apartments)).toEqual([["A", "Stair 2", "Stairs"], ["B", "Stair 1", "Stairs"]]);
    expect(words(office)).toEqual([["A", null, "Step-free"], ["B", null, "Step-free"]]);
  });

  test("knows which one the words are about, and which one is closed", () => {
    const flags = (says: typeof calm) => exitChoices(hotel, says).map(({ isTaken, isClosed }) => [isTaken, isClosed]);
    expect(flags(calm)).toEqual([[true, false], [false, false]]);
    expect(flags(blocked)).toEqual([[false, true], [true, false]]);
    expect(flags({ ...calm, isClosed: true })).toEqual([[true, true], [false, false]]); // For a moment, in the middle of the flip.
  });

  test("calls each place what its sign on the floor says. You wait in a refuge area, so it's no exit", () => {
    const refuge = planOf(INPUTS.find(({ name }) => name === "made-up/refuge")!);
    const words = (noStairs: boolean) => exitChoices(refuge, { ...calm, noStairs }).map(({ words, note }) => [words, note]);
    expect(words(false)).toEqual([["Exit A", "Stairs"], ["Exit B", "Stairs"]]);
    expect(words(true)).toEqual([["Refuge area A", "Wait there for help"]]);
  });

  test("leaves out what the map doesn't have", () => {
    expect(exitChoices(hotel, { ...calm, noStairs: true })).toEqual([]);
  });

  test.each(INPUTS)("$name: at most one is taken, and nobody is sent to a closed one", (input) => {
    const plan = planOf(input);
    for (const isBlocked of FLAGS) for (const noStairs of FLAGS) {
      const choices = exitChoices(plan, { isBlocked, noStairs, isClosed: isBlocked });
      const ways = noStairs ? plan.stepFree : plan.ways;
      const taken = choices.filter(({ isTaken }) => isTaken);
      expect(taken.map(({ id }) => id)).toEqual([(isBlocked ? ways.b : ways.a)?.destination.id].filter(Boolean));
      expect(taken.some(({ isClosed }) => isClosed)).toBe(false);
      if (noStairs) expect(choices.every(({ needsStairs }) => needsStairs !== true)).toBe(true);
    }
  });
});
