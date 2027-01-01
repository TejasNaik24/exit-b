import { describe, expect, test } from "vitest";
import { planOf } from "../motion/ways";
import { ALL, reading } from "../sign/fixtures/readings";
import { signsOn } from "./signs";

const plan = (name: string) => {
  const { sign, size } = reading(name);
  return planOf({ sign, size, picture: null });
};

describe("signsOn", () => {
  test("the hotel: you first, then both ways out, then everything else", () => {
    const hotel = plan("second/01");
    const signs = signsOn(hotel, hotel.ways, false);
    expect(signs.slice(0, 3).map(({ text, letter }) => [text, letter])).toEqual([["You", null], ["Exit A", "A"], ["Exit B", "B"]]);
    expect(signs.filter(({ kind }) => kind === "room")).toHaveLength(26);
    expect(signs.map(({ text }) => text)).toContain("Elevator");
    expect(signs.some(({ isClosed }) => isClosed)).toBe(false);
  });

  test("a blocked exit says so in words", () => {
    const hotel = plan("second/01");
    const closed = signsOn(hotel, hotel.ways, true).filter(({ isClosed }) => isClosed);
    expect(closed.map(({ text, letter }) => [text, letter])).toEqual([["Exit A closed", "A"]]);
  });

  test("without stairs, an exit you can't use has no letter", () => {
    const apartments = plan("second/02");
    const signs = signsOn(apartments, apartments.stepFree, false);
    expect(signs.filter(({ letter }) => letter !== null)).toEqual([]);
    expect(signs.map(({ text }) => text)).toEqual(expect.arrayContaining(["Stair 1", "Stair 2"]));
  });

  test.each(ALL)("$name: every sign has its own ID and a place", ({ name }) => {
    const each = plan(name);
    for (const ways of [each.ways, each.stepFree]) {
      const signs = signsOn(each, ways, ways.a !== null);
      expect(new Set(signs.map(({ id }) => id)).size).toBe(signs.length);
      for (const { at, text } of signs) {
        expect(Number.isFinite(at.x + at.y)).toBe(true);
        expect(text).not.toBe("");
      }
    }
  });
});
