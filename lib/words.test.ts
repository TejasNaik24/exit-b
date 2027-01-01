import { describe, expect, test } from "vitest";
import { planOf } from "./motion/ways";
import type { ReadErrorCode } from "./reading/events";
import type { Problem } from "./reading/session";
import { INPUTS } from "./floor/testing";
import { ALL, SAVED } from "./sign/fixtures/readings";
import { backAt, besidesDoors, bigWords, blockWords, clock, countWords, doingWords, floorName, leadsTo, leadWords, moreWords, NOTICES, noWayOut, photoProblem, readingProblem, stairsWords, unsureWords, whereAreYou } from "./words";

const CODES: ReadErrorCode[] = ["daily_limit", "busy", "region", "too_slow", "no_connection", "not_a_map", "unusable", "photo_too_big", "bad_photo", "server"];
const PROBLEMS: Problem[] = ["heic", "cant_open", "too_small", "only_a_link", "still_reading"];
const FLAGS = [false, true];

const messages = [
  ...CODES.map((code) => readingProblem({ code })),
  ...PROBLEMS.map(photoProblem),
  ...FLAGS.flatMap((isBlocked) => FLAGS.map((noStairs) => noWayOut({ isBlocked, noStairs }))),
  ...FLAGS.flatMap((isTouch) => FLAGS.map((isFlat) => whereAreYou(isTouch, isFlat))),
];

describe("every message", () => {
  const texts = [...messages.flatMap(({ title, text }) => [title, text]), ...Object.values(NOTICES), ...(["A", "B"] as const).map(leadsTo)];

  test("is short and calm, with whole sentences and no big promises", () => {
    expect(texts.length).toBeGreaterThan(40);
    for (const text of texts) {
      expect(text).toMatch(/^[A-Z].*[.?]$/);
      expect(text).not.toMatch(/[—–!'"]|\.\.\.|…|\s\s|sorry|oops|please|egress|seamless|\bAI\b|revolution|save lives|school/i);
      expect(text.length).toBeLessThanOrEqual(150);
    }
    for (const { title } of messages) expect(title.length).toBeLessThanOrEqual(50);
  });

  test("says what helps", () => {
    for (const code of CODES) expect(readingProblem({ code }).help.length).toBeGreaterThan(0);
    expect(readingProblem({ code: "daily_limit" }).help).toEqual(["samples"]); // Trying again would fail until the next day.
    expect(readingProblem({ code: "region" }).help).toEqual(["samples"]);
    expect(readingProblem({ code: "not_a_map" }).help[0]).toBe("photo"); // The same photo would fail again.
    expect(readingProblem({ code: "busy" }).help[0]).toBe("again");
    expect(photoProblem("still_reading").help).toEqual([]); // Only Cancel helps, and that's always there.
  });
});

describe("when the free readings come back", () => {
  const midnight = "2027-01-02T08:00:00.000Z"; // Midnight in California.
  const at = (now: string, timeZone: string) => backAt(midnight, new Date(now), timeZone);

  test("is said in the visitor's own time", () => {
    expect(at("2027-01-01T20:00:00Z", "America/New_York")).toBe("tomorrow at 3:00 AM");
    expect(at("2027-01-02T06:00:00Z", "America/New_York")).toBe("today at 3:00 AM"); // It's already past midnight there.
    expect(at("2027-01-01T20:00:00Z", "Asia/Tokyo")).toBe("today at 5:00 PM");
    expect(at("2027-01-01T20:00:00Z", "Pacific/Honolulu")).toBe("today at 10:00 PM");
    expect(at("2027-01-01T20:00:00Z", "Asia/Kolkata")).toBe("today at 1:30 PM");
  });

  test("is part of the message, and without a time it still says something true", () => {
    const { text } = readingProblem({ code: "daily_limit", resetsAt: midnight }, new Date("2027-01-01T20:00:00Z"), "America/New_York");
    expect(text).toContain("tomorrow at 3:00 AM, your time");
    expect(readingProblem({ code: "daily_limit" }).text).toContain("midnight in California");
  });
});

test("nobody who can't use stairs is told to take them", () => {
  for (const { sign, size } of Object.values(INPUTS)) {
    const { a, b } = planOf({ sign, size, picture: null }).stepFree;
    for (const way of [a, b]) for (const { text } of way?.steps ?? []) expect(text).not.toMatch(/take the stairs/i);
  }
});

describe("no way out", () => {
  test("says exactly what the map doesn't have", () => {
    expect(noWayOut({ isBlocked: false, noStairs: false }).title).toBe("No way out on this map.");
    expect(noWayOut({ isBlocked: true, noStairs: false }).title).toBe("No other way out on this map.");
    expect(noWayOut({ isBlocked: false, noStairs: true }).title).toBe("No way out without stairs on this map.");
    expect(noWayOut({ isBlocked: true, noStairs: true }).title).toBe("No other way out without stairs on this map.");
    expect(noWayOut({ isBlocked: false, noStairs: true }).text).toContain("where to wait for help");
  });
});

describe("the directions", () => {
  test("are split into the big words and the rest, and nothing gets lost", () => {
    for (const { name, sign, size } of SAVED) {
      const { ways, stepFree } = planOf({ sign, size, picture: null });
      for (const { text } of [ways.a, ways.b, stepFree.a, stepFree.b].flatMap((way) => way?.steps ?? [])) {
        const [big, more] = [bigWords(text), moreWords(text)];
        expect(big.length, `${name}: ${big}`).toBeLessThanOrEqual(40);
        expect(`${big}.${more && ` ${more}`}`, name).toBe(text.replaceAll("'", "’"));
      }
    }
    expect(bigWords("Go left. Pass 6 doors on your left and 8 doors on your right.")).toBe("Go left");
    expect(bigWords("You're at the exit. Take the stairs.")).toBe("You’re at the exit");
    expect(moreWords("You're at the exit. Take the stairs.")).toBe("Take the stairs.");
  });

  test("come with where they lead, and after a blocked way also why", () => {
    expect(leadsTo("A")).toBe("This way to Exit A.");
    expect(leadsTo("B")).toBe("Exit A is blocked. This way to Exit B.");
    expect(NOTICES.facing).toBe("Start facing the map on the wall."); // There's a second map on the screen.
    expect([false, true].map((isBlocked) => blockWords(isBlocked))).toEqual(["What if it’s blocked?", "Open Exit A again"]); // Not "Back to Exit A": that sounds like a direction.
  });
});

describe("where the directions lead", () => {
  const waysOf = (name: string, noStairs = false) => {
    const { sign, size } = SAVED.find((one) => one.name.startsWith(name)) ?? ALL.find((one) => one.name.startsWith(name))!;
    const { ways, stepFree } = planOf({ sign, size, picture: null });
    return noStairs ? stepFree : ways;
  };

  test("is said before the steps, and after a blocked way also why", () => {
    expect(leadWords(waysOf("second/01"), false)).toBe("This way to Exit A.");
    expect(leadWords(waysOf("second/01"), true)).toBe("Exit A is blocked. This way to Exit B.");
  });

  test("isn't said where there's no way to go", () => {
    expect(leadWords(waysOf("first/15"), false)).toBeNull(); // Already at the exit. The only step says so.
    expect(leadWords(waysOf("first/15"), true)).toBe("Exit A is blocked. This way to Exit B.");
    expect(leadWords(waysOf("first/11"), true)).toBeNull(); // There's only one exit.
    expect(leadWords(waysOf("first/13"), false)).toBeNull(); // No dot yet.
  });

  test("never calls a refuge area an exit", () => {
    expect(leadWords(waysOf("made-up/refuge", true), false)).toBe("This way to refuge area A.");
    expect(blockWords(false, "Refuge area A")).toBe("What if it’s blocked?");
    expect(blockWords(true, "Refuge area A")).toBe("Open refuge area A again");
  });
});

test("above the photo it says what really happens right now", () => {
  const live = { by: "live", step: "thinking", heading: null } as const;
  expect(doingWords({ ...live, step: "sending" })).toBe("Sending the photo"); // Nobody is looking at it yet.
  expect(doingWords(live)).toBe("Gemini is looking at the map");
  expect(doingWords({ ...live, heading: "Counting the doors" })).toBe("Gemini: Counting the doors");
  expect(doingWords({ ...live, step: "finding", heading: "Counting the doors" })).toBe("Gemini: Counting the doors");
  for (const by of ["saved", "known"] as const) expect(doingWords({ by, step: "finding", heading: null })).toBe("Gemini read this map earlier"); // Now it isn't even asked.
});

test("what Gemini wasn't sure about is counted right", () => {
  expect([1, 3].map(unsureWords)).toEqual(["1 thing Gemini wasn’t sure about", "3 things Gemini wasn’t sure about"]);
});

test("counts only say what's there, with the right ending", () => {
  expect(countWords({ hallways: 7, doors: 26, exits: 1 })).toEqual([[7, "hallways"], [26, "doors"], [1, "exit"]]);
  expect(countWords({ hallways: 1, doors: 0, exits: 0 })).toEqual([[1, "hallway"]]);
});

test("stairs are only ruled out when the map is sure", () => {
  expect([true, false, null].map(stairsWords)).toEqual(["Stairs", "Step-free", "May have stairs"]);
});

test("a floor is called by its name, and a bare number gets the word", () => {
  expect(["4", "12", "3F", "B1", "G", "PLAN 0", "Ground Floor", "Level 2", "4th Floor"].map(floorName)).toEqual(
    ["Floor 4", "Floor 12", "Floor 3F", "Floor B1", "Floor G", "PLAN 0", "Ground Floor", "Level 2", "4th Floor"]);
  expect([null, "", "  "].map(floorName)).toEqual([null, null, null]);
});

test("time so far", () => {
  expect([0, 999, 21_000, 65_400, 600_000].map(clock)).toEqual(["0:00", "0:00", "0:21", "1:05", "10:00"]);
});

test("the doors are a picture, and everything else a step says stays there as words", () => {
  expect(besidesDoors("Take the hallway next to this one. Pass 5 doors on your left and 2 doors on your right.")).toBe("Take the hallway next to this one.");
  expect(besidesDoors("Pass 6 doors on your left.")).toBe("");
  expect(besidesDoors("Take the stairs.")).toBe("Take the stairs.");
  expect(besidesDoors("")).toBe("");
});
